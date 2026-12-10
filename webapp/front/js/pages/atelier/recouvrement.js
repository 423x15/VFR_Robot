// Recouvrement de jonction d'un cordon fermé : le trajet part L/2 avant la jonction, fait le tour et s'arrête L/2 après ;
// le débit monte sur les L premiers mm et redescend sur les L derniers, qui couvrent le même endroit de la pièce : en
// chaque point, montée + descente = débit de croisière. Logique pure.
import { estFerme } from "./remplissage.js";

export const RECOUVREMENT_AUTO_MM = 30;      // réglage automatique, plafonné au quart du tour (petites formes)
const COTE_DROIT_MIN_MM = 5;                 // en dessous, pas de « côté » : la jonction reste au départ du tracé
const ANGLE_DROIT_RAD = (0.5 * Math.PI) / 180; // deux segments consécutifs dans le même alignement (un cercle tourne de plus)
const PAS_MM = 1;
const EPS = 1e-6;

// La boucle d'un chemin fermé : sommets distincts (point de fermeture retiré), abscisse de chacun et longueur du tour.
function boucle(chemin) {
  const p = [];
  for (const q of chemin) if (!p.length || Math.hypot(q[0] - p[p.length - 1][0], q[1] - p[p.length - 1][1]) > EPS) p.push(q);
  while (p.length > 2 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) <= EPS) p.pop();
  const s = [0];
  for (let i = 1; i <= p.length; i++) {
    const a = p[i - 1], b = p[i % p.length];
    s.push(s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return { p, s, tour: s[p.length] };
}

const modulo = (x, m) => ((x % m) + m) % m;

function pointDeBoucle({ p, s, tour }, x) {
  const d = modulo(x, tour);
  let bas = 0, haut = p.length;                 // s[bas] <= d < s[haut]
  while (haut - bas > 1) { const m = (bas + haut) >> 1; if (s[m] <= d) bas = m; else haut = m; }
  const a = p[bas], b = p[(bas + 1) % p.length], l = s[bas + 1] - s[bas], k = l > 0 ? (d - s[bas]) / l : 0;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

export const pointSurBoucle = (chemin, x) => pointDeBoucle(boucle(chemin), x);

// Forme de la montée (t de 0 à 1) réglée au Banc : droite à 0 ; courbure positive = bombée, donc plus de matière là où les
// deux passages se recouvrent, négative = moins. La descente est son miroir.
export function poidsRampe(t, courbure) {
  const x = Math.max(0, Math.min(1, t));
  return courbure ? x ** (2 ** (-courbure * 0.3)) : x;
}

// `reglage` : la recette (jonction_mm, jonction_courbure, repris du Banc).
export function recouvrementEffectif(element, reglage) {
  if (!element || element.type !== "cordon" || !estFerme(element)) return 0;
  const { tour } = boucle(element.chemin);
  if (!(tour > 0)) return 0;
  const v = element.recouvrement_mm;
  if (v === null || v === undefined || !Number.isFinite(v)) return Math.min(reglage?.jonction_mm ?? RECOUVREMENT_AUTO_MM, tour / 4);
  return Math.min(tour, Math.max(0, v));
}

// Abscisse (mm depuis le début du tracé) de la jonction : milieu du plus long côté droit, sinon 0 (cercle).
export function positionJonction(chemin) {
  const b = boucle(chemin), n = b.p.length;
  if (n < 3) return 0;
  const direction = (i) => {
    const a = b.p[i % n], c = b.p[(i + 1) % n];
    return Math.atan2(c[1] - a[1], c[0] - a[0]);
  };
  const tourne = (i) => {                       // le sommet i casse-t-il l'alignement ?
    const d = direction(i) - direction(i - 1 + n);
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > ANGLE_DROIT_RAD;
  };
  const coins = [];
  for (let i = 0; i < n; i++) if (tourne(i)) coins.push(i);
  let meilleur = null;
  coins.forEach((i, k) => {
    const j = coins[(k + 1) % coins.length];
    const longueur = modulo(b.s[j] - b.s[i], b.tour);
    if (!meilleur || longueur > meilleur.longueur + EPS) meilleur = { debut: b.s[i], longueur };
  });
  if (!meilleur || meilleur.longueur < COTE_DROIT_MIN_MM) return 0;
  return modulo(meilleur.debut + meilleur.longueur / 2, b.tour);
}

// Abscisses (mm, non repliées) de `de` à `a` : les sommets de la boucle, et des points intermédiaires tous les PAS_MM au plus.
function abscissesEntre(b, de, a, reperes = []) {
  const sommets = [];
  for (let t = Math.floor(de / b.tour) - 1; t * b.tour < a; t++) {
    for (let i = 0; i < b.p.length; i++) {
      const x = t * b.tour + b.s[i];
      if (x > de + EPS && x < a - EPS) sommets.push(x);
    }
  }
  const jalons = [de, ...[...sommets, ...reperes.filter((x) => x > de + EPS && x < a - EPS)].sort((x, y) => x - y), a];
  const sortie = [de];
  for (let i = 1; i < jalons.length; i++) {
    const x0 = jalons[i - 1], x1 = jalons[i];
    if (x1 - x0 <= EPS) continue;
    const m = Math.max(1, Math.ceil((x1 - x0) / PAS_MM - EPS));
    for (let k = 1; k <= m; k++) sortie.push(x0 + ((x1 - x0) * k) / m);
  }
  return sortie;
}

// Trajet réellement parcouru, ou null (forme ouverte, recouvrement à 0) :
// points [u, v], abscisses (fraction 0–1 de chaque point sur le tracé d'origine), poids (rampe 0–1 à appliquer au débit).
export function trajetRecouvrement(element, reglage) {
  const L = recouvrementEffectif(element, reglage);
  if (!(L > 0)) return null;
  const b = boucle(element.chemin), jonction = positionJonction(element.chemin);
  const de = jonction - L / 2, total = b.tour + L;
  const x = abscissesEntre(b, de, de + total, [de + L, de + b.tour]);      // sommets des rampes inclus
  return {
    points: x.map((v) => pointDeBoucle(b, v)),
    abscisses: x.map((v) => modulo(v, b.tour) / b.tour),
    poids: x.map((v) => poidsRampe(Math.min((v - de) / L, (de + total - v) / L), reglage?.jonction_courbure)),
    longueurMm: L, tourMm: b.tour, jonctionMm: jonction,
  };
}

// La zone de recouvrement sur la pièce (polyligne), pour la surligner ; null sans recouvrement.
export function zoneRecouvrement(element, reglage) {
  const L = recouvrementEffectif(element, reglage);
  if (!(L > 0)) return null;
  const b = boucle(element.chemin), de = positionJonction(element.chemin) - L / 2;
  return abscissesEntre(b, de, de + L).map((v) => pointDeBoucle(b, v));
}
