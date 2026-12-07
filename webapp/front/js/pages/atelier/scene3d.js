// Vue 3D façon logiciel de tranchage : logique pure (pas de Three.js ici). Le trajet vient du serveur (`/api/apercu` ou
// `/api/piece/{id}/apercu`) : la pointe y est à la hauteur de dépôt au-dessus de la surface. Le cordon, lui, est posé SUR la
// surface : on le redescend de l'écart de l'élément. Il apparaît au fil de la lecture.
import { couleurTension } from "./debit-trace.js";

export const LARGEUR_CORDON_MM = 1.5;          // largeur affichée du cordon (affichage seulement)
export const DIAMETRE_POINT_MM = 3;

const cumul = (points) => {
  const c = [0];
  for (let i = 1; i < points.length; i++) c.push(c[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return c;
};

// Valeur (tension, écart…) à la fraction f de la longueur d'un chemin, interpolée entre ses points.
export function valeurA(valeurs, points, f) {
  if (!valeurs || !valeurs.length) return 0;
  if (valeurs.length === 1 || points.length < 2) return valeurs[0];
  const c = cumul(points), total = c[c.length - 1], cible = Math.min(1, Math.max(0, f)) * total;
  for (let i = 1; i < c.length; i++) {
    if (cible <= c[i] || i === c.length - 1) {
      const l = c[i] - c[i - 1], k = l > 0 ? (cible - c[i - 1]) / l : 0;
      return valeurs[i - 1] + (valeurs[i] - valeurs[i - 1]) * Math.min(1, Math.max(0, k));
    }
  }
  return valeurs[valeurs.length - 1];
}

// Cordons à dessiner : un par tronçon de dosage du trajet. `elements` = ceux de la requête d'exécution (tensions, écarts).
// Chaque cordon : {troncon (index dans le trajet), type, points [[u, v, h_surface]], couleurs (une par point)}.
export function cordonsDuTrajet(trajet, elements) {
  const sortie = [];
  trajet.forEach((t, i) => {
    if (t.type !== "dose" && t.type !== "dwell") return;
    const e = elements[t.element - 1];
    if (!e) return;
    const fr = cumul(t.points), total = fr[fr.length - 1] || 1;
    const points = t.points.map(([u, v, h], k) => {
      const ecart = e.hauteurs_mm ? valeurA(e.hauteurs_mm, e.points, fr[k] / total) : (e.hauteur_mm || 0);
      return [u, v, h - ecart];
    });
    const couleurs = t.points.map((_, k) => couleurTension(t.type === "dwell" ? e.debit_v : valeurA(e.tensions, e.points, fr[k] / total)));
    sortie.push({ troncon: i, type: t.type, points: t.type === "dwell" ? points.slice(0, 1) : points, couleurs });
  });
  return sortie;
}

// Part de chaque tronçon déjà parcourue à `instant` (0 à 1). Avant la lecture (instant ≤ 0) : tout est montré.
export function revelation(trajet, instant) {
  if (!(instant > 0)) return trajet.map(() => 1);
  let debut = 0;
  return trajet.map((t) => {
    const f = t.duree_s > 0 ? (instant - debut) / t.duree_s : (instant >= debut ? 1 : 0);
    debut += t.duree_s;
    return Math.min(1, Math.max(0, f));
  });
}

// Lignes de la grille du plateau (repère plateau, mm) : [[u0, v0], [u1, v1], majeure].
export function grillePlateau(largeur, profondeur, pas = 10, pasMajeur = 50) {
  const lignes = [];
  for (let u = 0; u <= largeur + 1e-9; u += pas) lignes.push([[u, 0], [u, profondeur], Math.abs(u % pasMajeur) < 1e-6]);
  for (let v = 0; v <= profondeur + 1e-9; v += pas) lignes.push([[0, v], [largeur, v], Math.abs(v % pasMajeur) < 1e-6]);
  return lignes;
}

// Texte de l'écart sous la vue : ce que la pointe fera, en mm au-dessus de la surface.
export function texteEcart(recette, piece) {
  const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const surface = piece ? "the part" : (recette.epaisseur_mm > 0 ? `the ${fmt(recette.epaisseur_mm)} mm part` : "the table");
  return `Tip ${fmt(recette.hauteur_mm)} mm above ${surface} while dispensing · travel ${fmt(recette.hauteur_deplacement_mm)} mm above the highest point.`;
}
