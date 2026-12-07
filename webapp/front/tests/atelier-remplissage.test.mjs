import test from "node:test";
import assert from "node:assert/strict";
import { REMPLISSAGE_DEFAUT, normaliserRemplissage, estFerme, seRecoupe, passesRemplissage } from "../js/pages/atelier/remplissage.js";

// Plus grand angle (degrés) entre deux segments consécutifs d'un chemin (segments nuls ignorés).
function angleMaxDeg(p) {
  let max = 0, prec = null;
  for (let i = 1; i < p.length; i++) {
    const d = [p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]], n = Math.hypot(...d);
    if (n < 1e-9) continue;
    if (prec) max = Math.max(max, Math.acos(Math.max(-1, Math.min(1, (prec[0] * d[0] + prec[1] * d[1]) / (Math.hypot(...prec) * n)))) * 180 / Math.PI);
    prec = d;
  }
  return max;
}
function dansPolygone([u, v], poly) {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ui, vi] = poly[i], [uj, vj] = poly[j];
    if ((vi > v) !== (vj > v) && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) dedans = !dedans;
  }
  return dedans;
}
function distanceAuBord([u, v], poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [a, b] = poly[i], [c, e] = poly[(i + 1) % poly.length];
    const du = c - a, dv = e - b, l2 = du * du + dv * dv;
    const t = l2 ? Math.max(0, Math.min(1, ((u - a) * du + (v - b) * dv) / l2)) : 0;
    d = Math.min(d, Math.hypot(u - (a + t * du), v - (b + t * dv)));
  }
  return d;
}
const carre = [[0, 0], [20, 0], [20, 20], [0, 20]];

test("carré 20 × 20, écart 2, contour tracé : une seule passe, lignes à 2 mm du bord, demi-tours arrondis", () => {
  const { passes, erreur } = passesRemplissage(carre, [], { ...REMPLISSAGE_DEFAUT });
  assert.equal(erreur, null);
  assert.equal(passes.length, 1);
  const p = passes[0], vs = p.map((q) => q[1]), us = p.map((q) => q[0]);
  assert.ok(Math.min(...vs) >= 2 - 1e-6 && Math.max(...vs) <= 18 + 1e-6);
  assert.ok(Math.min(...us) >= 2 - 1.0 - 1e-6 && Math.max(...us) <= 18 + 1.0 + 1e-6);   // demi-tour : déborde de r = écart/2
  assert.ok(angleMaxDeg(p) < 110, `angle max ${angleMaxDeg(p)}`);                        // jamais de coin vif (coupure M7)
  assert.equal(new Set(vs.filter((v) => Math.abs(v - Math.round(v)) < 1e-6 && Math.round(v) % 2 === 0).map(Math.round)).size, 9);   // 9 lignes, v = 2, 4 … 18
});

test("sans contour : retrait d'un demi-écart", () => {
  const vs = passesRemplissage(carre, [], { ...REMPLISSAGE_DEFAUT, contour: false }).passes.flat().map((q) => q[1]);
  assert.ok(Math.abs(Math.min(...vs) - 1) < 1e-6 && Math.abs(Math.max(...vs) - 19) < 1e-6);
});

test("angle 90° : les lignes deviennent verticales", () => {
  const { passes } = passesRemplissage(carre, [], { ...REMPLISSAGE_DEFAUT, angle_deg: 90 });
  let longs = 0;
  for (const p of passes) for (let i = 1; i < p.length; i++) {
    const du = p[i][0] - p[i - 1][0], dv = p[i][1] - p[i - 1][1];
    if (Math.abs(dv) >= 0.9 && Math.abs(du) < 1e-6) longs++;
  }
  assert.ok(longs > 50);
  const us = passes.flat().map((q) => q[0]);
  assert.ok(Math.abs(Math.min(...us) - 2) < 1e-6 && Math.abs(Math.max(...us) - 18) < 1e-6);
});

test("anneau (trou au centre) : rien dans le trou, rien à moins d'un demi-écart de son bord", () => {
  const grand = [[0, 0], [40, 0], [40, 40], [0, 40]], trou = [[10, 10], [30, 10], [30, 30], [10, 30]];
  const { passes, erreur } = passesRemplissage(grand, [trou], { ...REMPLISSAGE_DEFAUT });
  assert.equal(erreur, null);
  assert.ok(passes.length >= 1);
  for (const q of passes.flat()) {
    assert.ok(!dansPolygone(q, trou), `point ${q} dans le trou`);
    assert.ok(distanceAuBord(q, trou) >= 1 - 1e-6, `point ${q} trop près du trou`);
    assert.ok(dansPolygone(q, grand));
  }
  const lignesHautes = passes.flat().filter((q) => Math.abs(q[1] - 20) < 1e-6);   // v = 20 traverse le trou
  assert.ok(lignesHautes.some((q) => q[0] < 10) && lignesHautes.some((q) => q[0] > 30));
});

test("forme en U : jamais de demi-tour qui traverse le vide entre les branches", () => {
  const u = [[0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [10, 10], [10, 30], [0, 30]];
  const { passes, erreur } = passesRemplissage(u, [], { ...REMPLISSAGE_DEFAUT });
  assert.equal(erreur, null);
  for (const q of passes.flat()) assert.ok(dansPolygone(q, u), `point ${q} hors du U`);
  for (const p of passes) assert.ok(angleMaxDeg(p) < 110);
});

test("bande trop étroite : aucune passe, erreur Too small", () => {
  const r = passesRemplissage([[0, 0], [50, 0], [50, 1.5], [0, 1.5]], [], REMPLISSAGE_DEFAUT);
  assert.equal(r.erreur, "Too small to fill at this spacing");
  assert.deepEqual(r.passes, []);
});

test("forme en 8 : refus « crosses itself »", () => {
  assert.equal(seRecoupe([[0, 0], [10, 10], [10, 0], [0, 10]]), true);
  assert.equal(seRecoupe(carre), false);
  const r = passesRemplissage([[0, 0], [10, 10], [10, 0], [0, 10]], [], REMPLISSAGE_DEFAUT);
  assert.equal(r.erreur, "This shape crosses itself: it cannot be filled.");
  assert.deepEqual(r.passes, []);
});

test("estFerme : cercle, courbe fermée, contour d'image fermé ; pas une ligne ni une courbe ouverte", () => {
  assert.equal(estFerme({ type: "cordon", forme: "cercle", chemin: [[0, 0], [1, 1]], params: {} }), true);
  assert.equal(estFerme({ type: "cordon", forme: "courbe", chemin: [[0, 0], [5, 0], [5, 5]], params: { ferme: true } }), true);
  assert.equal(estFerme({ type: "cordon", forme: "libre", chemin: [[0, 0], [10, 0], [10, 10], [0.3, 0.2]], params: {} }), true);
  assert.equal(estFerme({ type: "cordon", forme: "ligne", chemin: [[0, 0], [10, 0]], params: {} }), false);
  assert.equal(estFerme({ type: "cordon", forme: "courbe", chemin: [[0, 0], [5, 0], [5, 5]], params: { ferme: false } }), false);
  assert.equal(estFerme({ type: "point", x: 1, y: 1 }), false);
});

test("normaliserRemplissage : écart borné 1..20, angle ramené dans [0,180), null reste null", () => {
  assert.deepEqual(normaliserRemplissage({ ...REMPLISSAGE_DEFAUT, ecart_mm: 0.2, angle_deg: 270 }), { ...REMPLISSAGE_DEFAUT, ecart_mm: 1, angle_deg: 90 });
  assert.deepEqual(normaliserRemplissage({ ...REMPLISSAGE_DEFAUT, ecart_mm: 50, angle_deg: -45 }), { ...REMPLISSAGE_DEFAUT, ecart_mm: 20, angle_deg: 135 });
  assert.equal(normaliserRemplissage(null), null);
});

// ---- Relecture finale (2026-12-08) : demi-tours vraiment arrondis après simplification, demi-tours sans contour, trou rempli
// Simplification de Douglas-Peucker à 0,1 mm : proche du découpage en lignes du serveur (segmenter_chemin, tolérance 0,1).
function simplifier(pts, tol = 0.1) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let iMax = 0, dMax = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((pts[i][0] - a[0]) * dx + (pts[i][1] - a[1]) * dy) / l2)) : 0;
    const d = Math.hypot(pts[i][0] - (a[0] + t * dx), pts[i][1] - (a[1] + t * dy));
    if (d > dMax) { dMax = d; iMax = i; }
  }
  if (dMax <= tol) return [a, b];
  return [...simplifier(pts.slice(0, iMax + 1), tol).slice(0, -1), ...simplifier(pts.slice(iMax), tol)];
}
const cercleP = (cx, cy, r, n = 200) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(2 * Math.PI * i / n), cy + r * Math.sin(2 * Math.PI * i / n)]);

test("après simplification à 0,1 mm, aucun virage de plus de 110° (cercle, losange, carré incliné, triangle)", () => {
  const cas = [
    [cercleP(50, 50, 10), 1, 0], [cercleP(100, 100, 75), 1, 0],
    [[[50, 30], [70, 50], [50, 70], [30, 50]], 1, 0],
    [[[0, 0], [20, 0], [20, 20], [0, 20]], 2, 30],
    [[[0, 0], [60, 0], [30, 25]], 1.5, 0],
  ];
  for (const [poly, ecart, angle] of cas) {
    const { passes } = passesRemplissage(poly, [], { ...REMPLISSAGE_DEFAUT, ecart_mm: ecart, angle_deg: angle });
    for (const p of passes) assert.ok(angleMaxDeg(simplifier(p)) <= 110, `écart ${ecart}, angle ${angle} : ${angleMaxDeg(simplifier(p)).toFixed(0)}°`);
  }
});

test("sans contour, un rectangle se remplit en une seule passe (demi-tours au ras du bord acceptés)", () => {
  const { passes } = passesRemplissage([[0, 0], [20, 0], [20, 20], [0, 20]], [], { ...REMPLISSAGE_DEFAUT, contour: false });
  assert.equal(passes.length, 1);
});

test("trou lui-même rempli sans contour : la forme extérieure s'arrête à un demi-écart de son bord (pas de bande sèche)", () => {
  // bord du trou à v = 9 : lignes de l'extérieur à v = 2, 4, 6, 8 ; à 1 mm du trou, la ligne v = 8 n'est gardée que si le trou est sans bord
  const trou = [[10, 9], [30, 9], [30, 30], [10, 30]];
  const sous = (t) => Math.max(...passesRemplissage([[0, 0], [40, 0], [40, 40], [0, 40]], [t], { ...REMPLISSAGE_DEFAUT }).passes.flat()
    .filter(([u]) => u > 12 && u < 28).map((q) => q[1]).filter((v) => v < 9));
  assert.ok(Math.abs(sous({ chemin: trou, sansBord: true }) - 8) < 1e-6);
  assert.ok(Math.abs(sous(trou) - 6) < 1e-6);                    // bord dosé : un écart entier
});
