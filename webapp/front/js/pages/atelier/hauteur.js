// Z variable d'un cordon : logique pure. Un cordon a des REPÈRES [fraction de la longueur, Z mm] :
//  - courbe : les points clés qui portent un `z_mm` (le Z suit donc le point quand on le déplace) ;
//  - autres cordons : `profil_z.reperes`.
// Entre deux repères le Z est interpolé linéairement ; avant le premier et après le dernier il reste constant ; sans repère
// le cordon garde le Z de dépôt de la recette (comportement d'avant).
import { longueurChemin, reglagesEffectifs } from "./modele.js";
import { projeterSurChemin } from "./peinture.js";

const ECART_FUSION = 1e-6;

function trierFusionner(liste) {
  const tries = liste.filter(([f, z]) => Number.isFinite(f) && Number.isFinite(z)).sort((a, b) => a[0] - b[0]);
  const sortie = [];
  for (const r of tries) {
    if (sortie.length && Math.abs(sortie[sortie.length - 1][0] - r[0]) < ECART_FUSION) sortie[sortie.length - 1] = [...r];
    else sortie.push([...r]);
  }
  return sortie;
}

export function reperesZ(element) {
  if (element.type !== "cordon") return [];
  if (element.forme === "courbe") {
    const marques = element.params.points_cles.filter((k) => Number.isFinite(k.z_mm));
    return trierFusionner(marques.map((k) => [projeterSurChemin(element.chemin, k.u, k.v).f, k.z_mm]));
  }
  return element.profil_z && Array.isArray(element.profil_z.reperes) ? trierFusionner(element.profil_z.reperes) : [];
}

export function zA(reperes, f, defaut) {
  if (!reperes.length) return defaut;
  if (reperes.length === 1 || f <= reperes[0][0]) return reperes[0][1];
  const dernier = reperes[reperes.length - 1];
  if (f >= dernier[0]) return dernier[1];
  for (let i = 1; i < reperes.length; i++) {
    if (f <= reperes[i][0]) {
      const [f0, z0] = reperes[i - 1], [f1, z1] = reperes[i];
      return z0 + ((z1 - z0) * (f - f0)) / (f1 - f0);
    }
  }
  return dernier[1];
}

// Un Z par point du chemin (fraction = distance cumulée / longueur, comme les tensions) ; null sans repère.
export function zParPoint(element, recette) {
  const reperes = reperesZ(element);
  if (!reperes.length) return null;
  const defaut = reglagesEffectifs(element, recette).z_depot_mm, total = longueurChemin(element.chemin);
  let cumul = 0;
  return element.chemin.map(([u, v], i) => {
    if (i > 0) cumul += Math.hypot(u - element.chemin[i - 1][0], v - element.chemin[i - 1][1]);
    return zA(reperes, total > 0 ? cumul / total : 0, defaut);
  });
}

// Fraction du cordon la plus proche d'un clic (u, v), ou null si le clic est à plus de `toleranceMm` du cordon.
export function fractionDepuisClic(element, u, v, toleranceMm) {
  const p = projeterSurChemin(element.chemin, u, v);
  return p.distanceMm <= toleranceMm ? p.f : null;
}

export function alerteHauteur(reperes, zDeplacement) {
  const trop_haut = reperes.find(([, z]) => z <= zDeplacement);
  return trop_haut ? `Height ${Math.round(trop_haut[1] * 100) / 100} mm is not below the travel Z (${zDeplacement} mm): Z+ lowers the tip.` : null;
}

// Repères affichables d'un cordon : {ref (pour marquerZ/effacerZ), cle (id de poignée), f, z, u, v}.
export function stationsZ(element) {
  if (element.type !== "cordon") return [];
  if (element.forme === "courbe") {
    return element.params.points_cles.map((k, i) => ({ k, i })).filter(({ k }) => Number.isFinite(k.z_mm))
      .map(({ k, i }) => ({ ref: { index: i }, cle: `${element.id}#${i}`, f: projeterSurChemin(element.chemin, k.u, k.v).f, z: k.z_mm, u: k.u, v: k.v }));
  }
  const reperes = (element.profil_z && element.profil_z.reperes) || [];
  const total = longueurChemin(element.chemin);
  return reperes.map(([f, z], i) => {
    const [u, v] = pointAFraction(element.chemin, f, total);
    return { ref: { i }, cle: `${element.id}#z${i}`, f, z, u, v };
  });
}

export function pointAFraction(chemin, f, total = longueurChemin(chemin)) {
  let reste = f * total;
  for (let i = 1; i < chemin.length; i++) {
    const l = Math.hypot(chemin[i][0] - chemin[i - 1][0], chemin[i][1] - chemin[i - 1][1]);
    if (reste <= l || i === chemin.length - 1) {
      const t = l > 0 ? Math.min(1, reste / l) : 0;
      return [chemin[i - 1][0] + t * (chemin[i][0] - chemin[i - 1][0]), chemin[i - 1][1] + t * (chemin[i][1] - chemin[i - 1][1])];
    }
    reste -= l;
  }
  return chemin[0];
}

// Courbe [fraction, Z] pour le petit graphe de hauteur.
export function courbeZ(element, recette, n = 60) {
  const reperes = reperesZ(element), defaut = reglagesEffectifs(element, recette).z_depot_mm;
  return Array.from({ length: n + 1 }, (_, i) => [i / n, zA(reperes, i / n, defaut)]);
}
