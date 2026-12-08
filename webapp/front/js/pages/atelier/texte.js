// Texte de l'Atelier : écrire un message avec le robot, en capitales « classiques » à un seul trait. Logique pure.
//
// Police faite pour ce projet (pas de police existante copiée) : chaque caractère est une liste de traits continus, pensés
// pour le dosage (le moins de levées de pointe possible, aucun trait repassé deux fois : la colle s'accumulerait). Unités :
// hauteur des capitales = 10, ligne de base y = 0, y vers le HAUT ; x vers la droite, à partir de 0.
// Un trait = suite de points [x, y] et d'arcs { arc: [cx, cy, rx, ry, angleDébut°, angleFin°] } (sens trigonométrique si
// angleFin > angleDébut). Un point de dosage = { point: [x, y] } (le point final de « . », « ! », « ? », « : »).
// Repère du plateau (u, v) : u vers la droite, v vers l'avant (vers le bas de l'écran) ; l'origine donnée est le coin
// HAUT-GAUCHE du texte.

const PAS_ARC_DEG = 10;
const ECART_LETTRES = 2.5;          // espace entre deux lettres (unités)
const LARGEUR_ESPACE = 5;
const INTERLIGNE = 16;
export const HAUTEUR_LETTRE_MM = { min: 5, max: 200, defaut: 30 };
export const LONGUEUR_MESSAGE_MAX = 80;

const arc = (cx, cy, rx, ry, a0, a1) => ({ arc: [cx, cy, rx, ry, a0, a1] });
const point = (x, y) => ({ point: [x, y] });

// [largeur, traits]
const GLYPHES = {
  A: [6, [[[0, 0], [3, 10], [6, 0]], [[1.2, 4], [4.8, 4]]]],
  B: [6.5, [[[0, 5], [3.5, 5], arc(3.5, 7.5, 2.5, 2.5, -90, 90), [0, 10], [0, 0], [4, 0], arc(4, 2.5, 2.5, 2.5, -90, 90)]]],
  C: [6, [[arc(3, 5, 3, 5, 45, 315)]]],
  D: [6, [[[0, 0], [0, 10], [2, 10], arc(2, 5, 4, 5, 90, -90), [0, 0]]]],
  E: [5.5, [[[5.5, 10], [0, 10], [0, 0], [5.5, 0]], [[0, 5], [4.5, 5]]]],
  F: [5.5, [[[5.5, 10], [0, 10], [0, 0]], [[0, 5], [4.5, 5]]]],
  G: [6, [[arc(3, 5, 3, 5, 45, 360), [3.5, 5]]]],
  H: [6, [[[0, 0], [0, 10]], [[6, 0], [6, 10]], [[0, 5], [6, 5]]]],
  I: [0, [[[0, 0], [0, 10]]]],
  J: [5, [[[5, 10], [5, 3], arc(2.5, 3, 2.5, 3, 0, -180)]]],
  K: [6, [[[0, 0], [0, 10]], [[6, 10], [0, 4]], [[2, 6], [6, 0]]]],
  L: [5, [[[0, 10], [0, 0], [5, 0]]]],
  M: [8, [[[0, 0], [0, 10], [4, 3], [8, 10], [8, 0]]]],
  N: [6, [[[0, 0], [0, 10], [6, 0], [6, 10]]]],
  O: [6, [[arc(3, 5, 3, 5, 90, 450)]]],
  P: [6, [[[0, 0], [0, 10], [3.5, 10], arc(3.5, 7.5, 2.5, 2.5, 90, -90), [0, 5]]]],
  Q: [6, [[arc(3, 5, 3, 5, 90, 450)], [[3.5, 2.5], [6.2, -0.5]]]],
  R: [6, [[[0, 0], [0, 10], [3.5, 10], arc(3.5, 7.5, 2.5, 2.5, 90, -90), [0, 5]], [[3, 5], [6, 0]]]],
  S: [6, [[arc(3, 7.5, 3, 2.5, 30, 270), arc(3, 2.5, 3, 2.5, 90, -150)]]],
  T: [6, [[[0, 10], [6, 10]], [[3, 10], [3, 0]]]],
  U: [6, [[[0, 10], [0, 3], arc(3, 3, 3, 3, 180, 360), [6, 10]]]],
  V: [6, [[[0, 10], [3, 0], [6, 10]]]],
  W: [8, [[[0, 10], [2, 0], [4, 7], [6, 0], [8, 10]]]],
  X: [6, [[[0, 10], [6, 0]], [[0, 0], [6, 10]]]],
  Y: [6, [[[0, 10], [3, 5], [6, 10]], [[3, 5], [3, 0]]]],
  Z: [6, [[[0, 10], [6, 10], [0, 0], [6, 0]]]],
  0: [6, [[arc(3, 5, 3, 5, 90, 450)]]],
  1: [3, [[[0, 8], [2.5, 10], [2.5, 0]]]],
  2: [6, [[arc(3, 7, 3, 3, 150, -30), [0, 0], [6, 0]]]],
  3: [6, [[arc(3, 7.5, 3, 2.5, 150, -90), arc(3, 2.5, 3, 2.5, 90, -150)]]],
  4: [6, [[[4.5, 0], [4.5, 10], [0, 3], [6, 3]]]],
  5: [6, [[[5.5, 10], [0.9, 10], arc(3, 3, 3, 3, 135, -150)]]],
  6: [6, [[arc(3, 5, 3, 5, 70, 180), arc(3, 3, 3, 3, 180, 540)]]],
  7: [6, [[[0, 10], [6, 10], [2, 0]]]],
  8: [6, [[arc(3, 7.5, 2.5, 2.5, -90, 270), arc(3, 2.5, 3, 2.5, 90, -270)]]],
  9: [6, [[arc(3, 7, 3, 3, 0, 360), [6, 4], arc(3, 4, 3, 4, 0, -120)]]],
  ".": [0, [point(0, 0)]],
  ",": [1, [[[1, 0.5], [0, -1.5]]]],
  "!": [0, [[[0, 10], [0, 3]], point(0, 0)]],
  "?": [6, [[arc(3, 7.5, 3, 2.5, 160, -90), [3, 3]], point(3, 0)]],
  ":": [0, [point(0, 6), point(0, 0.5)]],
  "-": [4, [[[0, 4.5], [4, 4.5]]]],
  "'": [0, [[[0, 10], [0, 7.5]]]],
  "+": [5, [[[0, 4.5], [5, 4.5]], [[2.5, 2], [2.5, 7]]]],
  "/": [5, [[[0, 0], [5, 10]]]],
  "(": [1.5, [[arc(3, 5, 3, 6.5, 130, 230)]]],
  ")": [1.5, [[arc(-1.5, 5, 3, 6.5, 50, -50)]]],
};
export const CARACTERES = Object.keys(GLYPHES).join("");

// Capitales classiques : minuscules en capitales, accents retirés (É -> E), retours à la ligne gardés. Les caractères sans
// dessin sont retirés et renvoyés dans `inconnus` (pour le dire à l'opérateur).
export function normaliserMessage(brut) {
  const sansAccents = String(brut || "").replace(/\r\n?/g, "\n").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  let texte = "";
  const inconnus = [];
  for (const c of sansAccents) {
    if (c === " " || c === "\n" || GLYPHES[c]) texte += c;
    else if (!inconnus.includes(c)) inconnus.push(c);
  }
  return { texte, inconnus };
}

// Un trait de la police -> liste de points [x, y] (unités de la police), arcs découpés tous les PAS_ARC_DEG.
function polyligne(trait) {
  const pts = [];
  const pousser = (p) => { const d = pts.at(-1); if (!d || Math.hypot(p[0] - d[0], p[1] - d[1]) > 1e-6) pts.push(p); };
  for (const m of trait) {
    if (Array.isArray(m)) { pousser(m); continue; }
    const [cx, cy, rx, ry, a0, a1] = m.arc;
    const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / PAS_ARC_DEG));
    for (let i = 0; i <= n; i++) {
      const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
      pousser([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
  }
  return pts;
}

// Message -> { traits: [[[u, v], …], …], points: [[u, v], …], lettres (lettre de chaque trait), lettresPoints, largeur_mm,
// hauteur_mm }. L'origine est le coin haut-gauche ; chaque ligne est alignée à gauche.
export function traitsTexte(message, { origine, hauteur_mm }) {
  const { texte } = normaliserMessage(message);
  const k = hauteur_mm / 10;
  const traits = [], lettres = [], points = [], lettresPoints = [];
  let largeur = 0, nbLignes = 0;
  texte.split("\n").forEach((ligne, iLigne) => {
    nbLignes++;
    let x = 0, larg = 0;
    const vers = ([gx, gy]) => [origine[0] + (x + gx) * k, origine[1] + (10 - gy + iLigne * INTERLIGNE) * k];
    for (const c of ligne) {
      if (c === " ") { x += LARGEUR_ESPACE + ECART_LETTRES; continue; }
      const [l, liste] = GLYPHES[c];
      for (const t of liste) {
        if (t.point) { points.push(vers(t.point)); lettresPoints.push(c); continue; }
        traits.push(polyligne(t).map(vers)); lettres.push(c);
      }
      larg = x + l;
      x += l + ECART_LETTRES;
    }
    largeur = Math.max(largeur, larg);
  });
  return { traits, lettres, points, lettresPoints, largeur_mm: largeur * k, hauteur_mm: nbLignes ? (10 + (nbLignes - 1) * INTERLIGNE) * k : 0 };
}

// Brouillons d'éléments de l'Atelier pour un message : un cordon (forme « libre ») par trait, qui garde le message et sa
// lettre (params.texte, pour le nom affiché), puis un point de dosage par point. Ordre : celui de l'écriture.
export function elementsTexte(message, options) {
  const r = traitsTexte(message, options);
  const { texte } = normaliserMessage(message);
  const etiquette = texte.replace(/\n/g, " ");
  const cordons = r.traits.map((chemin, i) => ({ type: "cordon", forme: "libre", chemin, params: { texte: { message: etiquette, lettre: r.lettres[i] } } }));
  const points = r.points.map(([x, y]) => ({ type: "point", x, y }));
  // les points de dosage (« . », bas de « ! ») viennent après tous les traits
  return [...cordons, ...points];
}
