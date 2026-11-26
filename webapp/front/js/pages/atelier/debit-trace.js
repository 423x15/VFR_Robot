// Lien entre le débit (V) et le parcours : couleur le long du tracé, position des nœuds sur le cordon. Logique pure.
import { longueurChemin } from "./modele.js";
import { tensionA } from "./profils.js";

// Échelle de chaleur : bleu-vert (débit faible) → orange-rouge (débit fort).
export function couleurTension(v) {
  const t = Math.min(10, Math.max(0, Number.isFinite(v) ? v : 0)) / 10;
  return `hsl(${Math.round(190 - 175 * t)}, 80%, ${Math.round(55 - 5 * t)}%)`;
}

// Point situé à la fraction f (0–1) de la longueur du parcours.
export function pointSurChemin(chemin, f) {
  if (chemin.length < 2) return chemin[0] ? [...chemin[0]] : [0, 0];
  const cible = Math.min(1, Math.max(0, f)) * longueurChemin(chemin);
  let parcouru = 0;
  for (let i = 1; i < chemin.length; i++) {
    const [u0, v0] = chemin[i - 1], [u1, v1] = chemin[i];
    const l = Math.hypot(u1 - u0, v1 - v0);
    if (parcouru + l >= cible && l > 0) {
      const k = (cible - parcouru) / l;
      return [u0 + (u1 - u0) * k, v0 + (v1 - v0) * k];
    }
    parcouru += l;
  }
  return [...chemin[chemin.length - 1]];
}

// Chemin re-découpé pour qu'aucun segment ne dépasse `pasMm` (les extrémités et les coins sont conservés).
export function echantillonnerChemin(chemin, pasMm) {
  if (chemin.length < 2) return chemin.map((p) => [...p]);
  const sortie = [[...chemin[0]]];
  for (let i = 1; i < chemin.length; i++) {
    const [u0, v0] = chemin[i - 1], [u1, v1] = chemin[i];
    const n = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) / pasMm));
    for (let k = 1; k <= n; k++) sortie.push([u0 + ((u1 - u0) * k) / n, v0 + ((v1 - v0) * k) / n]);
  }
  return sortie;
}

// Tronçons de même débit (arrondi à 0,25 V) pour colorer le tracé : [{v, points}], continus de bout en bout.
export function segmentsColores(chemin, profil, longueurMm) {
  const palier = (v) => Math.round(Math.min(10, Math.max(0, v)) * 4) / 4;
  if (chemin.length < 2 || !(longueurMm > 0)) return [{ v: palier(tensionA(profil, 0, longueurMm)), points: chemin.map((p) => [...p]) }];
  const pts = echantillonnerChemin(chemin, Math.max(2, longueurMm / 400));
  const cumul = [0];
  for (let i = 1; i < pts.length; i++) cumul.push(cumul[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cumul[cumul.length - 1] || 1;
  const groupes = [];
  for (let i = 1; i < pts.length; i++) {
    const v = palier(tensionA(profil, (cumul[i - 1] + cumul[i]) / 2 / total, longueurMm));
    const g = groupes[groupes.length - 1];
    if (g && g.v === v) g.points.push(pts[i]);
    else groupes.push({ v, points: [pts[i - 1], pts[i]] });
  }
  return groupes;
}
