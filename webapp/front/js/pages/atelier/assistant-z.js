// Assistant « Check with robot » de l'Atelier : le robot vient au-dessus de chaque arrêt de l'élément, l'opérateur recale
// l'objet, descend la pointe en Z puis enregistre ce Z. Ce module : la logique pure (arrêts, enregistrement) puis le DOM.
// Les arrêts sont CALCULÉS (l'opérateur ne pose rien) et relus à chaque rendu : un élément déplacé déplace ses arrêts.
import { longueurChemin } from "./modele.js";
import { pointSurChemin } from "./courbe.js";
import { projeterSurChemin } from "./peinture.js";
import { pointAFraction } from "./hauteur.js";

export const PAS_ARRET_MM = 50;          // cordons longs (spirale, cordon libre, sinusoïde) : un arrêt tous les ~50 mm
const TOLERANCE_F = 0.005;               // même tolérance que projet.marquerZ pour reconnaître un repère existant

const fractionsDe = (element) => {
  if (element.forme === "ligne") return [0, 1];
  if (element.forme === "cercle") return [0, 0.25, 0.5, 0.75];
  const n = Math.max(1, Math.ceil(longueurChemin(element.chemin) / PAS_ARRET_MM - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => i / n);
};

// Arrêts : [{ u, v, f, ref, z }] ; ref = { index } (courbe), { f } (autre cordon), { point: true } (Dot) ; z = Z déjà
// enregistré à cet arrêt ou null.
export function arretsAssistant(element) {
  if (!element) return [];
  if (element.type === "point") {
    return [{ u: element.x, v: element.y, f: 0, ref: { point: true }, z: Number.isFinite(element.z_depot_mm) ? element.z_depot_mm : null }];
  }
  if (element.type !== "cordon" || !Array.isArray(element.chemin) || element.chemin.length < 2) return [];
  if (element.forme === "courbe") {
    const { points_cles: k, ferme } = element.params;
    return k.map((p, i) => {
      const [u, v] = pointSurChemin(k, ferme, i);
      return { u, v, f: projeterSurChemin(element.chemin, u, v).f, ref: { index: i }, z: Number.isFinite(p.z_mm) ? p.z_mm : null };
    });
  }
  const total = longueurChemin(element.chemin), reperes = (element.profil_z && element.profil_z.reperes) || [];
  return fractionsDe(element).map((f) => {
    const [u, v] = pointAFraction(element.chemin, f, total);
    const r = reperes.find(([g]) => Math.abs(g - f) <= TOLERANCE_F);
    return { u, v, f, ref: { f }, z: r ? r[1] : null };
  });
}

// Enregistre le Z lu sur le robot pour un arrêt (une étape d'annulation).
export function enregistrerZ(projet, element, arret, z_mm) {
  if (arret.ref.point) projet.modifierElement(element.id, { z_depot_mm: z_mm });
  else projet.marquerZ(element.id, arret.ref, z_mm);
}
