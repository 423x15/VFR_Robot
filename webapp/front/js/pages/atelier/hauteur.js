// Hauteur variable d'un cordon : logique pure. Hauteur = écart pointe-surface en mm (le serveur en déduit le Z du robot à partir
// du zéro du plateau). Un cordon a des REPÈRES [fraction de la longueur, hauteur mm] :
//  - courbe : les points clés qui portent un `h_mm` (la hauteur suit donc le point quand on le déplace) ;
//  - autres cordons : `profil_h.reperes`.
// Entre deux repères la hauteur est interpolée linéairement ; avant le premier et après le dernier elle reste constante ; sans
// repère le cordon garde la hauteur de dépôt de la recette.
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
  let reperes;
  if (element.forme === "courbe") {
    const marques = element.params.points_cles.filter((k) => Number.isFinite(k.h_mm));
    reperes = trierFusionner(marques.map((k) => [projeterSurChemin(element.chemin, k.u, k.v).f, k.h_mm]));
  } else reperes = element.profil_h && Array.isArray(element.profil_h.reperes) ? trierFusionner(element.profil_h.reperes) : [];
  return estFerme(element) ? boucler(reperes) : reperes;
}

// Chemin fermé (rectangle, courbe fermée, cercle…) : le dernier point rejoint le premier.
function estFerme(element) {
  if (element.forme === "courbe") return !!element.params.ferme;
  const c = element.chemin, a = c[0], b = c[c.length - 1];
  return c.length > 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
}
// Sur un chemin fermé le Z est CYCLIQUE : du dernier repère il revient vers le premier en passant la jonction (f = 1 ≡ 0),
// au lieu de rester constant puis de sauter au départ.
function boucler(reperes) {
  if (reperes.length < 2) return reperes;
  const [f0, z0] = reperes[0], [fn, zn] = reperes[reperes.length - 1];
  const ecart = (1 - fn) + f0;
  const zJonction = ecart > ECART_FUSION ? zn + ((z0 - zn) * (1 - fn)) / ecart : z0;
  return trierFusionner([[0, zJonction], ...reperes, [1, zJonction]]);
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
export function hauteursParPoint(element, recette) {
  const reperes = reperesZ(element);
  if (!reperes.length) return null;
  const defaut = reglagesEffectifs(element, recette).hauteur_mm, total = longueurChemin(element.chemin);
  let cumul = 0;
  return element.chemin.map(([u, v], i) => {
    if (i > 0) cumul += Math.hypot(u - element.chemin[i - 1][0], v - element.chemin[i - 1][1]);
    return zA(reperes, total > 0 ? cumul / total : 0, defaut);
  });
}

export function alerteHauteur(reperes, hauteurDeplacement) {
  const trop_haut = reperes.find(([, h]) => h >= hauteurDeplacement);
  return trop_haut ? `Height ${Math.round(trop_haut[1] * 100) / 100} mm is not below the travel height (${hauteurDeplacement} mm).` : null;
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
  const reperes = reperesZ(element), defaut = reglagesEffectifs(element, recette).hauteur_mm;
  return Array.from({ length: n + 1 }, (_, i) => [i / n, zA(reperes, i / n, defaut)]);
}
