// Courbe par points de l'Atelier : logique pure. Repère du plateau (u, v) en mm.
//
// Un point clé est {u, v, type: "lisse"|"coin", rayon_mm}. La courbe passe par chaque point « lisse » sans cassure ; un point
// « coin » est une cassure, arrondie par un raccord circulaire si rayon_mm > 0 (le chemin ne passe alors plus par le sommet).
// Construction : un tronçon de Bézier cubique par paire de points clés (tangente = bissectrice des deux cordes au point lisse,
// direction de la corde au coin et aux extrémités d'une courbe ouverte), plus un arc par coin arrondi. Chaque tronçon est
// échantillonné séparément, extrémités exactes : les points clés sont donc de vrais échantillons du chemin.
export const RAYON_MAX_MM = 500;
const RATIO_RACCORD = 0.45;          // un raccord n'occupe jamais plus de 45 % d'une corde voisine
const EPS = 1e-9;

const diff = (a, b) => [a[0] - b[0], a[1] - b[1]];
const norme = (a) => Math.hypot(a[0], a[1]);
const unitaire = (a) => { const n = norme(a); return n < EPS ? null : [a[0] / n, a[1] / n]; };

function nettoyer(pointsCles, ferme) {
  const pts = [];
  for (const p of pointsCles || []) {
    const q = { u: p.u, v: p.v, type: p.type === "coin" ? "coin" : "lisse", rayon_mm: Math.min(RAYON_MAX_MM, Math.max(0, p.rayon_mm || 0)) };
    if (!Number.isFinite(q.u) || !Number.isFinite(q.v)) continue;
    const dernier = pts[pts.length - 1];
    if (dernier && Math.hypot(dernier.u - q.u, dernier.v - q.v) < 1e-6) continue;
    pts.push(q);
  }
  if (ferme && pts.length > 1 && Math.hypot(pts[0].u - pts[pts.length - 1].u, pts[0].v - pts[pts.length - 1].v) < 1e-6) pts.pop();
  return pts;
}

function bezier(b0, b1, b2, b3, t) {
  const m = 1 - t, c0 = m * m * m, c1 = 3 * m * m * t, c2 = 3 * m * t * t, c3 = t * t * t;
  return [c0 * b0[0] + c1 * b1[0] + c2 * b2[0] + c3 * b3[0], c0 * b0[1] + c1 * b1[1] + c2 * b2[1] + c3 * b3[1]];
}

function echantillonnerTroncon(fonction, longueurApprochee, pasMm) {
  const n = Math.max(1, Math.ceil(longueurApprochee / pasMm));
  const sortie = [];
  for (let k = 0; k <= n; k++) sortie.push(fonction(k / n));
  return sortie;
}

export function echantillonnerCourbe(pointsCles, ferme, pasMm = 1) {
  const pts = nettoyer(pointsCles, ferme);
  if (pts.length < 2) return [];
  const clos = !!ferme && pts.length >= 3;
  const n = pts.length;
  const P = pts.map((p) => [p.u, p.v]);
  const pred = (i) => (clos ? (i + n - 1) % n : i - 1);
  const succ = (i) => (clos ? (i + 1) % n : i + 1);
  const aVoisins = (i) => clos || (i > 0 && i < n - 1);

  // Tangentes d'entrée / sortie et extrémités (éventuellement raccourcies par un raccord) de chaque point clé.
  const cle = pts.map((p, i) => {
    const sortant = succ(i) < n && succ(i) >= 0 ? unitaire(diff(P[succ(i)], P[i])) : null;
    const entrant = pred(i) >= 0 && pred(i) < n ? unitaire(diff(P[i], P[pred(i)])) : null;
    let tIn = entrant || sortant, tOut = sortant || entrant;
    if (p.type === "lisse" && entrant && sortant) {
      const s = unitaire([entrant[0] + sortant[0], entrant[1] + sortant[1]]);
      if (s) { tIn = s; tOut = s; }
    }
    let arrivee = P[i], depart = P[i], arc = null;
    if (p.type === "coin" && p.rayon_mm > 0 && aVoisins(i) && entrant && sortant) {
      const a = [-entrant[0], -entrant[1]], b = sortant;
      const phi = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])));
      const bis = unitaire([a[0] + b[0], a[1] + b[1]]);
      if (bis && phi > 1e-3 && phi < Math.PI - 1e-3) {
        const tan = Math.tan(phi / 2);
        const cordeMin = Math.min(norme(diff(P[pred(i)], P[i])), norme(diff(P[succ(i)], P[i])));
        const t = Math.min(p.rayon_mm / tan, RATIO_RACCORD * cordeMin);
        const r = t * tan;
        const centre = [P[i][0] + bis[0] * (r / Math.sin(phi / 2)), P[i][1] + bis[1] * (r / Math.sin(phi / 2))];
        arrivee = [P[i][0] + a[0] * t, P[i][1] + a[1] * t];
        depart = [P[i][0] + b[0] * t, P[i][1] + b[1] * t];
        arc = { centre, r, de: arrivee, vers: depart };
      }
    }
    return { tIn, tOut, arrivee, depart, arc };
  });

  const troncon = (i) => {                              // Bézier de depart(i) à arrivee(succ(i))
    const j = succ(i), b0 = cle[i].depart, b3 = cle[j].arrivee, d = norme(diff(b3, b0));
    if (d < EPS) return null;
    const b1 = [b0[0] + cle[i].tOut[0] * d / 3, b0[1] + cle[i].tOut[1] * d / 3];
    const b2 = [b3[0] - cle[j].tIn[0] * d / 3, b3[1] - cle[j].tIn[1] * d / 3];
    return echantillonnerTroncon((t) => (t === 0 ? b0 : t === 1 ? b3 : bezier(b0, b1, b2, b3, t)), d * 1.1, pasMm);
  };
  const raccord = (i) => {
    const { arc } = cle[i];
    if (!arc) return null;
    const a0 = Math.atan2(arc.de[1] - arc.centre[1], arc.de[0] - arc.centre[0]);
    let da = Math.atan2(arc.vers[1] - arc.centre[1], arc.vers[0] - arc.centre[0]) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    return echantillonnerTroncon((t) => (t === 0 ? arc.de : t === 1 ? arc.vers : [arc.centre[0] + arc.r * Math.cos(a0 + da * t), arc.centre[1] + arc.r * Math.sin(a0 + da * t)]),
      arc.r * Math.abs(da), pasMm);
  };

  const morceaux = [];
  const dernierTroncon = clos ? n : n - 1;
  for (let i = 0; i < dernierTroncon; i++) {
    if (i > 0 || !clos) { const a = i > 0 ? raccord(i) : null; if (a) morceaux.push(a); }
    const m = troncon(i);
    if (m) morceaux.push(m);
  }
  if (clos) { const a = raccord(0); if (a) morceaux.push(a); }     // un coin arrondi au point 0 referme la boucle

  const chemin = [];
  for (const m of morceaux) for (let k = chemin.length ? 1 : 0; k < m.length; k++) chemin.push(m[k]);
  return chemin;
}

// ---- Poignée de rayon d'un coin : sur la bissectrice intérieure, à `decalageMm + r × (1/sin(φ/2) − 1)` du sommet
// (φ = angle intérieur ; decalageMm écarte la poignée du point clé tant que le rayon est nul).
function geometrieCoin(pointsCles, ferme, index) {
  const n = pointsCles.length, p = pointsCles[index];
  if (!p || p.type !== "coin") return null;
  const clos = !!ferme && n >= 3;
  const ip = clos ? (index + n - 1) % n : index - 1, is = clos ? (index + 1) % n : index + 1;
  if (ip < 0 || is >= n || !pointsCles[ip] || !pointsCles[is]) return null;
  const V = [p.u, p.v];
  const a = unitaire(diff([pointsCles[ip].u, pointsCles[ip].v], V)), b = unitaire(diff([pointsCles[is].u, pointsCles[is].v], V));
  if (!a || !b) return null;
  const phi = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])));
  const bis = unitaire([a[0] + b[0], a[1] + b[1]]);
  if (!bis || phi < 1e-3 || phi > Math.PI - 1e-3) return null;
  const cordeMin = Math.min(norme(diff([pointsCles[ip].u, pointsCles[ip].v], V)), norme(diff([pointsCles[is].u, pointsCles[is].v], V)));
  // Plafond : le raccord n'occupe jamais plus de 45 % d'une corde voisine (même règle que echantillonnerCourbe).
  return { V, bis, facteur: 1 / Math.sin(phi / 2) - 1, rayonMax: Math.min(RAYON_MAX_MM, RATIO_RACCORD * cordeMin * Math.tan(phi / 2)) };
}

export function positionPoigneeRayon(pointsCles, ferme, index, decalageMm = 0) {
  const g = geometrieCoin(pointsCles, ferme, index);
  if (!g) return null;
  const d = decalageMm + Math.min(g.rayonMax, Math.max(0, pointsCles[index].rayon_mm || 0)) * g.facteur;
  return [g.V[0] + g.bis[0] * d, g.V[1] + g.bis[1] * d];
}

export function rayonDepuisPosition(pointsCles, ferme, index, [u, v], decalageMm = 0) {
  const g = geometrieCoin(pointsCles, ferme, index);
  if (!g) return null;
  const s = (u - g.V[0]) * g.bis[0] + (v - g.V[1]) * g.bis[1] - decalageMm;
  return Math.min(g.rayonMax, Math.max(0, s / g.facteur));
}
