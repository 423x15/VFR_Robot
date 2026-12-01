// Pinceau de débit de l'Atelier : logique pure (façon Paint). Le débit d'un cordon peint est une rangée d'échantillons répartis
// sur toute sa longueur (profil de type « peinture »), alignés par FRACTION de la longueur : changer un peu la forme
// après coup garde la peinture à peu près au même endroit.
import { tensionA } from "./profils.js";

const borne = (v, a, b) => Math.min(b, Math.max(a, v));
const fini = (v, defaut) => (Number.isFinite(v) ? v : defaut);

// Profil courant (constant, rampe, sinus, perso…) échantillonné : un échantillon par mm, borné à 50–1000 intervalles.
export function creerPeinture(profil, longueurMm, debitBase) {
  const n = borne(Math.round(longueurMm), 50, 1000);
  const echantillons = Array.from({ length: n + 1 }, (_, i) => tensionA(profil, i / n, longueurMm));
  return { type: "peinture", base_v: debitBase, echantillons };
}

// Poids d'une goutte à la distance d du centre (mm), pinceau de rayon R : plateau plein jusqu'à durete × R, puis fondu lisse.
function poids(d, rayon, durete) {
  const t = d / rayon;
  if (t > 1) return 0;
  if (t <= durete) return 1;
  const u = (t - durete) / (1 - durete);
  return 1 - u * u * (3 - 2 * u);
}

// Un trait de pinceau : `poser(f)` pose une goutte à la fraction f et renvoie le nouveau profil (le profil d'origine n'est
// jamais modifié). L'intensité s'applique au TRAIT : repasser au même endroit pendant le même trait n'accumule pas.
export function creerTrait(profilAvant, { v, tailleMm, durete, force }, longueurMm) {
  const avant = profilAvant.echantillons;
  const n = avant.length - 1;
  const rayon = Math.max(1e-6, tailleMm / 2);
  const W = new Array(avant.length).fill(0);
  return {
    poser(f) {
      const centre = borne(f, 0, 1) * longueurMm;
      for (let i = 0; i <= n; i++) W[i] = Math.max(W[i], poids(Math.abs((i / n) * longueurMm - centre), rayon, durete));
      const echantillons = avant.map((a, i) => a + (v - a) * W[i] * force);
      return { ...profilAvant, echantillons };
    },
  };
}

// Projection d'un point (u, v) sur un chemin : fraction de la longueur (0–1) du point le plus proche et distance (mm).
export function projeterSurChemin(chemin, u, v) {
  if (chemin.length < 2) return { f: 0, distanceMm: chemin.length ? Math.hypot(u - chemin[0][0], v - chemin[0][1]) : Infinity };
  let total = 0;
  for (let i = 1; i < chemin.length; i++) total += Math.hypot(chemin[i][0] - chemin[i - 1][0], chemin[i][1] - chemin[i - 1][1]);
  let cumul = 0, meilleur = { f: 0, distanceMm: Infinity };
  for (let i = 1; i < chemin.length; i++) {
    const [ax, ay] = chemin[i - 1], [bx, by] = chemin[i];
    const dx = bx - ax, dy = by - ay, longueur = Math.hypot(dx, dy);
    const t = longueur === 0 ? 0 : borne(((u - ax) * dx + (v - ay) * dy) / (longueur * longueur), 0, 1);
    const d = Math.hypot(u - (ax + t * dx), v - (ay + t * dy));
    if (d < meilleur.distanceMm) meilleur = { f: total > 0 ? (cumul + t * longueur) / total : 0, distanceMm: d };
    cumul += longueur;
  }
  return meilleur;
}

export function borneesPinceau(p) {
  return { v: borne(fini(p.v, 5), 0, 10), tailleMm: borne(fini(p.tailleMm, 10), 2, 100), durete: borne(fini(p.durete, 0.5), 0, 1),
    force: borne(fini(p.force, 1), 0.05, 1), gomme: !!p.gomme };
}
