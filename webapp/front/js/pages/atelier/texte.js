// Texte de l'Atelier : écrire un message avec le robot, en capitales « classiques » à un seul trait. Logique pure.
//
// Police faite pour ce projet (pas de police existante copiée) : chaque caractère est une liste de traits continus, pensés
// pour le dosage (le moins de levées de pointe possible, aucun trait repassé deux fois : la colle s'accumulerait). Unités :
// hauteur des capitales = 10, ligne de base y = 0, y vers le HAUT ; x vers la droite, à partir de 0.
// Un trait = suite de points [x, y] et d'arcs { arc: [cx, cy, rx, ry, angleDébut°, angleFin°] } (sens trigonométrique si
// angleFin > angleDébut). Un point de dosage = { point: [x, y] } (le point final de « . », « ! », « ? », « : »).
// Repère du plateau (u, v) : u vers la droite, v vers l'avant (vers le bas de l'écran) ; l'origine donnée est le coin
// HAUT-GAUCHE du texte.
import { POLICE } from "./police.js";

const PAS_ARC_DEG = 10;
const ECART_LETTRES = 2.5;          // espace entre deux lettres (unités)
const LARGEUR_ESPACE = 5;
const INTERLIGNE = 16;
export const HAUTEUR_LETTRE_MM = { min: 5, max: 200, defaut: 30 };
export const LONGUEUR_MESSAGE_MAX = 80;


// La police ({ caractère: [largeur, traits] }) est dans police.js, partagée avec le serveur MCP.
const GLYPHES = POLICE;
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
