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

// Demi-tour : vrai demi-cercle de rayon r à l'abscisse x, de la ligne yA à la ligne yB, renflé vers `s` (+1 droite, −1 gauche).
// Rayon constant = écartement / 2 : après le découpage du serveur (0,1 mm) aucun virage ne dépasse 110° (pas de coupure M7).
function demiCercle(x, yA, yB, s) {
  const r = (yB - yA) / 2, yc = (yA + yB) / 2;
  const n = Math.max(8, Math.ceil((Math.PI * Math.abs(r)) / PAS_DEMI_TOUR_MM));
  const pts = [];
  for (let i = 1; i < n; i++) {
    const phi = -Math.PI / 2 + (Math.PI * i) / n;
    pts.push([x + s * Math.abs(r) * Math.cos(phi), yc + r * Math.sin(phi)]);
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
  // trou : un chemin (bord = cordon dosé, retrait e) ou {chemin, sansBord} (trou lui-même rempli sans contour, retrait e/2)
  const lesTrous = trous.map((t) => (Array.isArray(t) ? { chemin: t, sansBord: false } : t))
    .map((t) => ({ anneau: polygoneDe(t.chemin).map(tourner), d: t.sansBord ? e / 2 : e })).filter((t) => t.anneau.length >= 3);
  const anneauExt = ext.map(tourner);
  const anneaux = [anneauExt, ...lesTrous.map((t) => t.anneau)];
  const aretes = [];
  for (const [poly, d] of [[anneauExt, dExt], ...lesTrous.map((t) => [t.anneau, t.d])]) {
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

  // chaînage en allers-retours. Entre deux lignes voisines : la plus courte est prolongée jusqu'au bout de l'autre, puis un
  // demi-cercle ; sinon la plus longue est raccourcie ; si aucun raccord ne reste dans la zone, la passe s'arrête (montée,
  // déplacement, descente). Un point du raccord peut s'approcher d'un bord jusqu'au retrait moins le renflement (e/2), et
  // toucher le bord lui-même (sans contour, le demi-cercle arrive juste au bord).
  const valide = (q) => {
    let dmin = Infinity;
    for (const [a, b, d] of aretes) {
      const dist = distanceSegment(q, a, b);
      if (dist < d - e / 2 - 1e-6) return false;
      dmin = Math.min(dmin, dist);
    }
    return dmin <= 1e-6 || dansZone(q, anneaux);
  };
  const passes = [];
  for (;;) {
    const k0 = lignes.findIndex((l) => l.segments.some((sg) => !sg.pris));
    if (k0 < 0) break;
    let k = k0, dir = 1;
    let sg = lignes[k].segments.filter((x) => !x.pris).sort((p, q) => p.x0 - q.x0)[0];
    sg.pris = true;
    let debut = sg.x0;                                         // départ de la ligne en cours (pour un raccourcissement)
    let pts = ligne(sg.x0, sg.x1, lignes[k].y);
    for (;;) {
      const suivante = lignes[k + 1];
      if (!suivante) break;
      const P = pts[pts.length - 1], yA = lignes[k].y, yB = suivante.y;
      const proche = (x) => (dir > 0 ? x.x1 : x.x0), loin = (x) => (dir > 0 ? x.x0 : x.x1);
      const candidats = suivante.segments.filter((x) => !x.pris).sort((p, q) => Math.abs(proche(p) - P[0]) - Math.abs(proche(q) - P[0]));
      let trouve = null;
      for (const cand of candidats) {
        const xQ = proche(cand), xFin = loin(cand);
        // a) prolonger la plus courte jusqu'au bout de la plus longue
        const xt = dir > 0 ? Math.max(P[0], xQ) : Math.min(P[0], xQ);
        const prolong = [...(Math.abs(xt - P[0]) > 1e-9 ? ligne(P[0], xt, yA).slice(1) : []), ...demiCercle(xt, yA, yB, dir),
          ...ligne(xt, xFin, yB)];
        if (prolong.every(valide)) { trouve = { cand, ajout: prolong }; break; }
        // b) raccourcir la plus longue jusqu'au bout de la plus courte (si les deux lignes se recouvrent encore)
        const xi = dir > 0 ? Math.min(P[0], xQ) : Math.max(P[0], xQ);
        const dansCourante = dir > 0 ? xi > debut + LONGUEUR_MIN_MM : xi < debut - LONGUEUR_MIN_MM;
        const dansSuivante = dir > 0 ? xi > xFin + LONGUEUR_MIN_MM : xi < xFin - LONGUEUR_MIN_MM;
        if (dansCourante && dansSuivante) {
          const arc = demiCercle(xi, yA, yB, dir);
          if (arc.every(valide)) { trouve = { cand, ajout: [...arc, ...ligne(xi, xFin, yB)], couper: xi }; break; }
        }
      }
      if (!trouve) break;
      if (trouve.couper !== undefined) {                       // ligne courante raccourcie à couper
        while (pts.length > 1 && dir * (pts[pts.length - 1][0] - trouve.couper) > 1e-9) pts.pop();
        if (Math.abs(pts[pts.length - 1][0] - trouve.couper) > 1e-9) pts.push([trouve.couper, yA]);
      }
      trouve.cand.pris = true;
      pts = [...pts, ...trouve.ajout];
      debut = proche(trouve.cand); k += 1; dir = -dir;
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
  return dedans.filter((e) => !dedans.some((x) => x !== e && contient(polygoneDe(x.chemin), e.chemin)))
    .map((e) => (e.remplissage && !normaliserRemplissage(e.remplissage).contour ? { chemin: e.chemin, sansBord: true } : e.chemin));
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
