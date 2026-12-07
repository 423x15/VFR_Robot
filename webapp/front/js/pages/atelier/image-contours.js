// Import d'image : contours d'un logo ou d'une image -> cordons fermés pour un dosage à plat. Logique pure (pas de DOM).
// Chaîne : niveaux de gris -> seuil (Otsu, réglable) -> masque -> bords des pixels « dedans » suivis en boucles fermées ->
// lissage des marches (milieux des arêtes) -> simplification -> repère du plateau (mm) -> filtre de taille.
export const COTE_MAX_PX = 400;              // l'image est réduite à 400 px de côté au plus pour le calcul
export const CONTOURS_MAX = 60;              // plafond : jamais des centaines de petits cordons
export const TOLERANCE_MM = 0.3;             // simplification

// rgba (Uint8ClampedArray) -> gris (Uint8Array) ; un pixel transparent compte comme du blanc (fond).
export function niveauxDeGris(rgba) {
  const n = rgba.length / 4, g = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3] / 255, y = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    g[i] = Math.round(y * a + 255 * (1 - a));
  }
  return g;
}

// Seuil d'Otsu : sépare au mieux les deux populations de gris (le dessin et le fond).
export function seuilOtsu(gris) {
  const hist = new Array(256).fill(0);
  for (const v of gris) hist[v]++;
  const total = gris.length;
  let somme = 0;
  for (let i = 0; i < 256; i++) somme += i * hist[i];
  let sommeB = 0, poidsB = 0, meilleur = 0, seuil = 127;
  for (let t = 0; t < 256; t++) {
    poidsB += hist[t];
    if (!poidsB) continue;
    const poidsF = total - poidsB;
    if (!poidsF) break;
    sommeB += t * hist[t];
    const mB = sommeB / poidsB, mF = (somme - sommeB) / poidsF, v = poidsB * poidsF * (mB - mF) ** 2;
    if (v > meilleur) { meilleur = v; seuil = t; }
  }
  return seuil;
}

// 1 = dedans (plus sombre que le seuil, ou plus clair si `inverser`).
export function masque(gris, seuil, inverser = false) {
  const m = new Uint8Array(gris.length);
  for (let i = 0; i < gris.length; i++) m[i] = (gris[i] <= seuil) !== inverser ? 1 : 0;
  return m;
}

// Bords des pixels « dedans » suivis en boucles fermées (repère image : x à droite, y vers le bas). Chaque pixel dedans donne
// une arête orientée sur chaque côté qui touche le dehors (sens horaire à l'écran) ; les arêtes s'enchaînent par leurs sommets.
// À un sommet ambigu (deux pixels en diagonale) on tourne à droite d'abord : les deux pixels restent deux formes.
// Chaque boucle est rendue par les milieux de ses arêtes (les marches d'escalier deviennent des diagonales).
export function contours(m, l, h) {
  const dedans = (x, y) => x >= 0 && y >= 0 && x < l && y < h && m[y * l + x] === 1;
  const cle = (x, y) => y * (l + 1) + x;
  const aretes = [], depart = new Map();
  const ajouter = (x0, y0, x1, y1) => {
    const i = aretes.length; aretes.push([x0, y0, x1, y1]);
    const k = cle(x0, y0); if (!depart.has(k)) depart.set(k, []); depart.get(k).push(i);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
    if (!dedans(x, y)) continue;
    if (!dedans(x, y - 1)) ajouter(x, y, x + 1, y);
    if (!dedans(x + 1, y)) ajouter(x + 1, y, x + 1, y + 1);
    if (!dedans(x, y + 1)) ajouter(x + 1, y + 1, x, y + 1);
    if (!dedans(x - 1, y)) ajouter(x, y + 1, x, y);
  }
  const vue = new Uint8Array(aretes.length), boucles = [];
  const virage = (a, b) => {                       // > 0 : à droite à l'écran (y vers le bas)
    const [ax0, ay0, ax1, ay1] = aretes[a], [bx0, by0, bx1, by1] = aretes[b];
    return (ax1 - ax0) * (by1 - by0) - (ay1 - ay0) * (bx1 - bx0);
  };
  for (let i0 = 0; i0 < aretes.length; i0++) {
    if (vue[i0]) continue;
    const boucle = [];
    let i = i0;
    while (i !== undefined && !vue[i]) {
      vue[i] = 1; boucle.push(i);
      const [, , x1, y1] = aretes[i];
      const suivantes = (depart.get(cle(x1, y1)) || []).filter((j) => !vue[j] || j === i0);
      if (!suivantes.length) break;
      suivantes.sort((a, b) => virage(i, b) - virage(i, a));
      i = suivantes[0] === i0 && suivantes.length > 1 ? suivantes[1] : suivantes[0];
      if (i === i0) break;
    }
    if (boucle.length >= 4) boucles.push(boucle.map((k) => { const [x0, y0, x1, y1] = aretes[k]; return [(x0 + x1) / 2, (y0 + y1) / 2]; }));
  }
  return boucles;
}

export function aire(c) {
  let s = 0;
  for (let i = 0; i < c.length; i++) { const [x0, y0] = c[i], [x1, y1] = c[(i + 1) % c.length]; s += x0 * y1 - x1 * y0; }
  return s / 2;
}

// Ramer-Douglas-Peucker sur une boucle fermée (coupée en deux aux deux points les plus éloignés).
function rdp(points, tol) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy);
  let iMax = 0, dMax = -1;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const d = n > 0 ? Math.abs(dy * x - dx * y + b[0] * a[1] - b[1] * a[0]) / n : Math.hypot(x - a[0], y - a[1]);
    if (d > dMax) { dMax = d; iMax = i; }
  }
  if (dMax <= tol) return [a, b];
  return [...rdp(points.slice(0, iMax + 1), tol).slice(0, -1), ...rdp(points.slice(iMax), tol)];
}
export function simplifier(boucle, tol) {
  if (boucle.length < 4) return boucle.map((p) => [...p]);
  let loin = 0, dMax = -1;
  for (let i = 1; i < boucle.length; i++) { const d = Math.hypot(boucle[i][0] - boucle[0][0], boucle[i][1] - boucle[0][1]); if (d > dMax) { dMax = d; loin = i; } }
  const aller = rdp(boucle.slice(0, loin + 1), tol), retour = rdp([...boucle.slice(loin), boucle[0]], tol);
  return [...aller.slice(0, -1), ...retour.slice(0, -1)].map((p) => [...p]);
}

// Pixels -> mm du plateau : image centrée en (u, v), largeur `largeur_mm`, proportions gardées.
export function versPlateau(points, { u, v, largeur_mm }, l, h) {
  const k = largeur_mm / l;
  return points.map(([x, y]) => [u + (x - l / 2) * k, v + (y - h / 2) * k]);
}

// Formes dont le plus grand côté est sous `tailleMinMm` retirées ; les plus grandes d'abord, `max` au plus.
export function filtrer(cs, tailleMinMm, max = CONTOURS_MAX) {
  const taille = (c) => Math.max(Math.max(...c.map((p) => p[0])) - Math.min(...c.map((p) => p[0])), Math.max(...c.map((p) => p[1])) - Math.min(...c.map((p) => p[1])));
  return cs.filter((c) => taille(c) >= tailleMinMm).sort((a, b) => Math.abs(aire(b)) - Math.abs(aire(a))).slice(0, max);
}

// Chaîne complète. image = {rgba, l, h} (déjà réduite) ; pose = {u, v, largeur_mm} ; reglages = {seuil (null = Otsu), inverser,
// tailleMinMm}. -> {seuil, contours (mm, fermés, sans répéter le premier point), trop (vrai si le plafond a coupé)}.
export function contoursDeLImage({ rgba, l, h }, pose, { seuil = null, inverser = false, tailleMinMm = 2 } = {}) {
  const gris = niveauxDeGris(rgba), s = seuil === null ? seuilOtsu(gris) : seuil;
  const bruts = contours(masque(gris, s, inverser), l, h).map((c) => simplifier(versPlateau(c, pose, l, h), TOLERANCE_MM));
  const gardes = filtrer(bruts.filter((c) => c.length >= 3), tailleMinMm, Infinity);
  return { seuil: s, contours: gardes.slice(0, CONTOURS_MAX), trop: gardes.length > CONTOURS_MAX };
}
