// Formes de l'Atelier : logique pure. Repère du plateau (u, v) en mm.
import { echantillonnerCourbe } from "./courbe.js";
const LONGUEUR_MIN_MM = 1;
const SEGMENTS_CERCLE = 64;
const TOURS_SPIRALE = 3;
const PERIODES_SINUS = 4;
const POINTS_PAR_PERIODE = 40;

// Sinusoïde de p0 à p1 : `periodes` périodes entières, `amplitude` en mm (de part et d'autre de la droite p0-p1).
export function cheminSinusoide(p0, p1, { amplitude, periodes }) {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy);
  const ex = dx / l, ey = dy / l;
  const n = periodes * POINTS_PAR_PERIODE;
  const chemin = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, d = amplitude * Math.sin(2 * Math.PI * periodes * t);
    chemin.push([p0[0] + dx * t - ey * d, p0[1] + dy * t + ex * d]);
  }
  return chemin;
}

// ---- Poignées de la sinusoïde : « a » (amplitude) sur la première crête, « p » (période) au bout de la première période.
function repereSinusoide(chemin) {
  const p0 = chemin[0], p1 = chemin[chemin.length - 1];
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) || 1;
  return { p0, L, dir: [dx / L, dy / L], normale: [-dy / L, dx / L] };
}
export function poigneesSinusoide(chemin, params) {
  const { p0, L, dir, normale } = repereSinusoide(chemin), n = params.periodes;
  return [
    { id: "a", u: p0[0] + dir[0] * (L / (4 * n)) + normale[0] * params.amplitude, v: p0[1] + dir[1] * (L / (4 * n)) + normale[1] * params.amplitude },
    { id: "p", u: p0[0] + dir[0] * (L / n), v: p0[1] + dir[1] * (L / n) },
  ];
}
export function amplitudeDepuisPosition(chemin, [u, v]) {
  const { p0, normale } = repereSinusoide(chemin);
  return Math.min(100, Math.abs((u - p0[0]) * normale[0] + (v - p0[1]) * normale[1]));
}
export function periodesDepuisPosition(chemin, [u, v]) {
  const { p0, L, dir } = repereSinusoide(chemin);
  const lambda = (u - p0[0]) * dir[0] + (v - p0[1]) * dir[1];
  if (lambda <= L / 50) return 50;
  return Math.min(50, Math.max(1, Math.round(L / lambda)));
}

// Cercle et spirale paramétriques : régénérés depuis {centre, rayon (, tours)} quand on les règle après coup.
export function cheminCercle(centre, rayon) {
  const chemin = [];
  for (let i = 0; i <= SEGMENTS_CERCLE; i++) {
    const a = (2 * Math.PI * i) / SEGMENTS_CERCLE - Math.PI / 2;      // départ en haut
    chemin.push([centre[0] + rayon * Math.cos(a), centre[1] + rayon * Math.sin(a)]);
  }
  return chemin;
}
export function cheminSpirale(centre, rayon, tours) {
  const n = Math.max(SEGMENTS_CERCLE, Math.ceil(tours * SEGMENTS_CERCLE)), chemin = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = 2 * Math.PI * tours * t;
    chemin.push([centre[0] + rayon * t * Math.cos(a), centre[1] + rayon * t * Math.sin(a)]);
  }
  return chemin;
}

export function formeDepuisGeste(outil, p0, p1) {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  const l = Math.hypot(dx, dy);
  if (!(l >= LONGUEUR_MIN_MM)) return null;
  switch (outil) {
    case "ligne":
      return { forme: "ligne", chemin: [[...p0], [...p1]], params: { longueur: l } };
    case "rectangle": {
      // Courbe fermée à 4 coins vifs : mêmes poignées (coins, rayons) que toute courbe.
      const points_cles = [[p0[0], p0[1]], [p1[0], p0[1]], [p1[0], p1[1]], [p0[0], p1[1]]].map(([u, v]) => ({ u, v, rayon_mm: 0 }));
      return { forme: "courbe", chemin: echantillonnerCourbe(points_cles, true),
        params: { points_cles, ferme: true, modele: "rectangle", largeur: Math.abs(dx), hauteur: Math.abs(dy) } };
    }
    case "cercle":
      return { forme: "cercle", chemin: cheminCercle(p0, l), params: { rayon: l, centre: [...p0] } };
    case "spirale":
      return { forme: "spirale", chemin: cheminSpirale(p0, l, TOURS_SPIRALE), params: { rayon: l, tours: TOURS_SPIRALE, centre: [...p0] } };
    case "sinusoide": {
      const amplitude = l / 10;
      return { forme: "sinusoide", chemin: cheminSinusoide(p0, p1, { amplitude, periodes: PERIODES_SINUS }), params: { longueur: l, amplitude, periodes: PERIODES_SINUS } };
    }
    default:
      return null;
  }
}

export function echantillonner(points, pasMm = 1) {
  if (points.length === 0) return [];
  const sortie = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const d = sortie[sortie.length - 1];
    if (Math.hypot(points[i][0] - d[0], points[i][1] - d[1]) >= pasMm) sortie.push(points[i]);
  }
  const dernier = points[points.length - 1];
  if (sortie[sortie.length - 1] !== dernier) sortie.push(dernier);
  return sortie;
}

export function pointsHorsPlateau(chemin, largeur, profondeur) {
  const hors = [];
  chemin.forEach(([u, v], i) => {
    if (!(u >= 0 && u <= largeur && v >= 0 && v <= profondeur)) hors.push(i);
  });
  return hors;
}
