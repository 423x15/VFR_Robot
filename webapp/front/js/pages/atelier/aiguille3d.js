// Forme de l'aiguille côté écran (pur) : profil pour le dessin à plat et la vue 3D. Aucune collision calculée ici :
// le serveur fait foi.
export const COTES = [["diametre_mm", "Needle diameter", 0.1], ["longueur_mm", "Needle length", 0],
  ["cone_bas_mm", "Cone bottom diameter", 0.1], ["cone_haut_mm", "Cone top diameter", 0.1],
  ["cone_longueur_mm", "Cone length", 0], ["corps_mm", "Dispenser body diameter", 0.1]];
const MAXI = 150;

export function validerAiguille(a) {
  for (const [cle, nom, mini] of COTES) {
    const v = a[cle];
    if (!Number.isFinite(v) || v < mini || v > MAXI) return `${nom} must be between ${mini} and ${MAXI} mm.`;
  }
  return a.cone_haut_mm < a.cone_bas_mm ? "Cone top diameter must not be smaller than the bottom diameter." : null;
}

// [[rayon, hauteur au-dessus de la pointe], …] de bas en haut. Le corps n'a pas de limite : on en montre `hauteurCorps`.
export function profilAiguille(a, hauteurCorps = 40) {
  const r = a.diametre_mm / 2, bas = a.longueur_mm, haut = bas + a.cone_longueur_mm;
  const points = [[0, 0], [r, 0], [r, bas], [a.cone_bas_mm / 2, bas], [a.cone_haut_mm / 2, haut], [a.corps_mm / 2, haut], [a.corps_mm / 2, haut + hauteurCorps]];
  return points.filter((p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
}

// Contour fermé des deux côtés de l'axe, pour un dessin de profil.
export const contourProfil = (profil) => [...profil, ...profil.slice(1).reverse().map(([r, z]) => [-r, z])];
