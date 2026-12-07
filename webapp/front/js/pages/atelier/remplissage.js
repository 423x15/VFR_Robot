// Remplissage d'une forme fermée (zone de colle) : lignes parallèles en zigzag, reliées par des demi-tours arrondis, qui
// contournent les trous. Géométrie seule, logique pure (spec : docs/superpowers/specs/2026-12-08-remplissage-design.md).
//
// Retraits depuis les bords : bord extérieur à `ecart/2` si le contour n'est pas tracé, à `ecart` s'il l'est ; bord d'un trou
// (un cordon dosé) toujours à `ecart`. Les lignes sont échantillonnées tous les 1 mm et les demi-tours tous les 0,2 mm environ :
// le serveur exécute ces passes telles quelles (pas de lissage), un coin vif couperait le tracé continu M7.

export const REMPLISSAGE_DEFAUT = Object.freeze({ motif: "zigzag", ecart_mm: 2, angle_deg: 0, contour: true });
export const ECART_MIN_MM = 1, ECART_MAX_MM = 20;
export const ERREUR_RECOUPE = "This shape crosses itself: it cannot be filled.";
export const ERREUR_TROP_PETIT = "Too small to fill at this spacing";

const LONGUEUR_MIN_MM = 0.5;       // morceau de ligne plus court : écarté
const PAS_LIGNE_MM = 1;
const PAS_DEMI_TOUR_MM = 0.2;
const FERMETURE_MM = 0.5;          // premier et dernier point plus proches : chemin fermé (contours d'image)

const fini = (v) => typeof v === "number" && Number.isFinite(v);

export function normaliserRemplissage(r) {
  if (!r) return null;
  const ecart = fini(r.ecart_mm) ? Math.min(ECART_MAX_MM, Math.max(ECART_MIN_MM, r.ecart_mm)) : REMPLISSAGE_DEFAUT.ecart_mm;
  const a = fini(r.angle_deg) ? ((r.angle_deg % 180) + 180) % 180 : REMPLISSAGE_DEFAUT.angle_deg;
  return { motif: "zigzag", ecart_mm: ecart, angle_deg: a, contour: r.contour !== false };
}

export function estFerme(e) {
  if (!e || e.type !== "cordon" || !Array.isArray(e.chemin) || e.chemin.length < 2) return false;
  if (e.forme === "cercle") return true;
  if (e.forme === "courbe") return !!(e.params && e.params.ferme);
  const [a, b] = [e.chemin[0], e.chemin[e.chemin.length - 1]];
  return e.chemin.length >= 4 && Math.hypot(a[0] - b[0], a[1] - b[1]) <= FERMETURE_MM;
}

// Polygone d'un chemin fermé : points consécutifs confondus et point de fermeture retirés.
export function polygoneDe(chemin) {
  const p = [];
  for (const q of chemin) if (!p.length || Math.hypot(q[0] - p[p.length - 1][0], q[1] - p[p.length - 1][1]) > 1e-9) p.push([q[0], q[1]]);
  while (p.length > 2 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) <= FERMETURE_MM) p.pop();
  return p;
}

const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function coupe(a, b, c, d) {                     // intersection propre de [ab] et [cd]
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  return ((o1 > 1e-12 && o2 < -1e-12) || (o1 < -1e-12 && o2 > 1e-12)) && ((o3 > 1e-12 && o4 < -1e-12) || (o3 < -1e-12 && o4 > 1e-12));
}

export function seRecoupe(poly) {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;      // arêtes voisines par la fermeture
      if (coupe(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
    }
  }
  return false;
}

// Point dans la zone (pair-impair sur tous les anneaux : extérieur + trous).
function dansZone([x, y], anneaux) {
  let dedans = false;
  for (const poly of anneaux) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
    }
  }
  return dedans;
}

// Intervalle ouvert des x de la droite horizontale `y` à moins de `r` du segment [ab] (une capsule : convexe), ou null.
function bandeInterdite(a, b, y, r) {
  const morceaux = [];
  for (const c of [a, b]) {                       // disques aux extrémités
    const h = r * r - (y - c[1]) ** 2;
    if (h > 0) morceaux.push([c[0] - Math.sqrt(h), c[0] + Math.sqrt(h)]);
  }
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (L > 1e-12) {                                // bande : distance perpendiculaire < r et projection dans [0, 1]
    let lo = -Infinity, hi = Infinity;
    const borne = (k, c, min, max) => {           // min < k·x + c < max  (strict pour la perpendiculaire)
      if (Math.abs(k) < 1e-12) return c > min && c < max;
      const x1 = (min - c) / k, x2 = (max - c) / k;
      lo = Math.max(lo, Math.min(x1, x2)); hi = Math.min(hi, Math.max(x1, x2));
      return true;
    };
    // croix = dx·(y − ya) − dy·(x − xa) ; |croix| < r·L
    const okPerp = borne(-dy, dx * (y - a[1]) + dy * a[0], -r * L, r * L);
    // t·L² = (x − xa)·dx + (y − ya)·dy ∈ [0, L²]
    const okT = borne(dx, -a[0] * dx + (y - a[1]) * dy, -1e-12, L * L + 1e-12);
    if (okPerp && okT && hi > lo) morceaux.push([lo, hi]);
  }
  if (!morceaux.length) return null;
  return [Math.min(...morceaux.map((m) => m[0])), Math.max(...morceaux.map((m) => m[1]))];
}

function distanceSegment([x, y], a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
}

function soustraire(intervalles, [lo, hi]) {
  const sortie = [];
  for (const [a, b] of intervalles) {
    if (hi <= a || lo >= b) { sortie.push([a, b]); continue; }
    if (lo > a) sortie.push([a, lo]);
    if (hi < b) sortie.push([hi, b]);
  }
  return sortie;
}

// Demi-tour arrondi de P à Q (courbe de Bézier cubique, tangentes horizontales aux deux bouts, renflement de r vers `s`).
function demiTour(P, Q, s, r) {
  const h = (4 / 3) * r;
  const C1 = [P[0] + s * h, P[1]], C2 = [Q[0] + s * h, Q[1]];
  const n = Math.max(8, Math.ceil((Math.hypot(Q[0] - P[0], Q[1] - P[1]) + Math.PI * r) / PAS_DEMI_TOUR_MM));
  const pts = [];
  for (let i = 1; i < n; i++) {
    const t = i / n, m = 1 - t;
    pts.push([m ** 3 * P[0] + 3 * m * m * t * C1[0] + 3 * m * t * t * C2[0] + t ** 3 * Q[0],
      m ** 3 * P[1] + 3 * m * m * t * C1[1] + 3 * m * t * t * C2[1] + t ** 3 * Q[1]]);
  }
  return pts;
}

function ligne(x0, x1, y) {
  const n = Math.max(1, Math.ceil(Math.abs(x1 - x0) / PAS_LIGNE_MM));
  return Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y]);
}

export function passesRemplissage(polygone, trous, reglages) {
  const r = normaliserRemplissage(reglages) || REMPLISSAGE_DEFAUT;
  const ext = polygoneDe(polygone);
  if (ext.length < 3) return { passes: [], erreur: ERREUR_TROP_PETIT };
  if (seRecoupe(ext)) return { passes: [], erreur: ERREUR_RECOUPE };
  const e = r.ecart_mm, dExt = r.contour ? e : e / 2;
  const th = (r.angle_deg * Math.PI) / 180, c = Math.cos(th), sn = Math.sin(th);
  const tourner = ([u, v]) => [u * c + v * sn, -u * sn + v * c];             // repère où les lignes sont horizontales
  const retour = ([x, y]) => [x * c - y * sn, x * sn + y * c];
  const anneauExt = ext.map(tourner), anneauxTrous = trous.map((t) => polygoneDe(t).map(tourner)).filter((t) => t.length >= 3);
  const anneaux = [anneauExt, ...anneauxTrous];
  const aretes = [];
  for (const [poly, d] of [[anneauExt, dExt], ...anneauxTrous.map((t) => [t, e])]) {
    for (let i = 0; i < poly.length; i++) aretes.push([poly[i], poly[(i + 1) % poly.length], d]);
  }
  const ys = anneauExt.map((p) => p[1]), ymin = Math.min(...ys), ymax = Math.max(...ys);

  // segments par ligne
  const lignes = [];
  for (let y = ymin + dExt; y <= ymax - dExt + 1e-9; y += e) {
    const xs = [];
    for (const [a, b] of aretes) if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    xs.sort((p, q) => p - q);
    let intervalles = [];
    for (let i = 0; i + 1 < xs.length; i += 2) intervalles.push([xs[i], xs[i + 1]]);
    for (const [a, b, d] of aretes) {
      const interdit = bandeInterdite(a, b, y, d - 1e-9);
      if (interdit) intervalles = soustraire(intervalles, interdit);
    }
    lignes.push({ y, segments: intervalles.filter(([a, b]) => b - a >= LONGUEUR_MIN_MM).map(([a, b]) => ({ x0: a, x1: b, pris: false })) });
  }

  // chaînage en allers-retours ; un demi-tour qui sortirait de la zone termine la passe
  const passes = [];
  for (;;) {
    const k0 = lignes.findIndex((l) => l.segments.some((sg) => !sg.pris));
    if (k0 < 0) break;
    let k = k0, sg = lignes[k].segments.filter((x) => !x.pris).sort((p, q) => p.x0 - q.x0)[0], dir = 1;
    sg.pris = true;
    const pts = ligne(sg.x0, sg.x1, lignes[k].y);
    for (;;) {
      const suivante = lignes[k + 1];
      if (!suivante) break;
      const P = pts[pts.length - 1];
      const proche = (x) => (dir > 0 ? x.x1 : x.x0);
      const candidats = suivante.segments.filter((x) => !x.pris).sort((p, q) => Math.abs(proche(p) - P[0]) - Math.abs(proche(q) - P[0]));
      let choisi = null, raccord = null;
      for (const cand of candidats) {
        const Q = [proche(cand), suivante.y];
        const courbe = demiTour(P, Q, dir, e / 2);
        // dans la zone, et pas plus près d'un bord que le retrait moins le renflement (r = écart/2)
        const valide = courbe.every((q) => dansZone(q, anneaux) && aretes.every(([a, b, d]) => distanceSegment(q, a, b) >= d - e / 2 - 1e-6));
        if (valide) { choisi = cand; raccord = courbe; break; }
      }
      if (!choisi) break;
      choisi.pris = true; k += 1; dir = -dir;
      pts.push(...raccord, ...(dir > 0 ? ligne(choisi.x0, choisi.x1, suivante.y) : ligne(choisi.x1, choisi.x0, suivante.y)));
    }
    passes.push(pts.map(retour));
  }
  return passes.length ? { passes, erreur: null } : { passes: [], erreur: ERREUR_TROP_PETIT };
}

// ---- Dans le projet : trous et parcours d'une forme remplie

function pointDans([x, y], poly) {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
const contient = (poly, chemin) => chemin.every((q) => pointDans(q, poly));

// Chemins des autres formes fermées entièrement dans `element` ; une forme contenue dans un de ces trous (une île) n'en est pas un.
export function trousDe(element, elements) {
  if (!estFerme(element)) return [];
  const poly = polygoneDe(element.chemin);
  const dedans = elements.filter((e) => e !== element && (e.id === undefined || e.id !== element.id) && estFerme(e) && contient(poly, e.chemin));
  return dedans.filter((e) => !dedans.some((x) => x !== e && contient(polygoneDe(x.chemin), e.chemin))).map((e) => e.chemin);
}

const VIDE = Object.freeze({ passes: [], erreur: null });
const cache = new Map();
const TAILLE_CACHE = 200;

// Passes de remplissage d'un élément (vide s'il n'est pas rempli ou pas fermé). Mis en cache : le plateau est redessiné souvent.
export function parcoursRemplissage(element, elements) {
  if (!element || !element.remplissage || !estFerme(element)) return VIDE;
  const trous = trousDe(element, elements);
  const cle = JSON.stringify([element.chemin, trous, element.remplissage]);
  let r = cache.get(cle);
  if (!r) {
    r = passesRemplissage(element.chemin, trous, element.remplissage);
    if (cache.size >= TAILLE_CACHE) cache.clear();
    cache.set(cle, r);
  }
  return r;
}
