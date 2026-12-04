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

// ---------------------------------------------------------------- animation du trajet reçu du serveur
const longueurs = (points) => points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1], p[2] - points[i][2]));
const somme = (l) => l.reduce((a, b) => a + b, 0);
export const dureeTotale = (trajet) => somme(trajet.map((t) => t.duree_s));

// Dans un tronçon, le temps se répartit selon la longueur 3D parcourue.
function dansTroncon(t, fraction) {
  const l = longueurs(t.points), total = somme(l);
  let reste = fraction * total, i = 0;
  while (i < l.length - 1 && reste > l[i]) reste -= l[i++];
  const f = l[i] > 0 ? Math.min(1, reste / l[i]) : 0;
  const a = t.points[i], b = t.points[i + 1] || a;
  const [u, v, h] = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * f);
  return { u, v, h, type: t.type, element: t.element, raison: t.raisons[f < 0.5 ? i : i + 1] || null };
}

export function positionA(trajet, instant) {
  if (!trajet.length) return null;
  let reste = Math.max(0, instant);
  for (let i = 0; i < trajet.length; i++) {
    const t = trajet[i], dernier = i === trajet.length - 1;
    if (dernier || (t.duree_s > 0 && reste <= t.duree_s)) return dansTroncon(t, t.duree_s > 0 ? Math.min(1, reste / t.duree_s) : 0);
    reste -= t.duree_s;
  }
  return null;
}

// Premier instant du dosage de l'élément refusé qui porte cette raison (à défaut, d'un autre de ses tronçons).
export function instantDuRefus(trajet, { element, raison }) {
  const trouver = (genres) => {
    let avant = 0;
    for (const t of trajet) {
      const k = t.element === element && genres.includes(t.type) ? t.raisons.indexOf(raison) : -1;
      if (k >= 0) {
        const l = longueurs(t.points), total = somme(l);
        const dans = total > 0 ? (somme(l.slice(0, k)) / total) * t.duree_s : t.duree_s / 2;
        return avant + Math.min(t.duree_s, dans + 1e-6);          // la borne exacte appartient au tronçon précédent
      }
      avant += t.duree_s;
    }
    return null;
  };
  return trouver(["dose", "dwell"]) ?? trouver(["descend", "travel", "lift"]);
}

export const libelleInstant = (p) => (p ? `${p.type === "dose" || p.type === "dwell" ? "Dosing" : "Travel"} · element ${p.element}` : "");
