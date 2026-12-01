import test from "node:test";
import assert from "node:assert/strict";
import { echantillonnerCourbe } from "../js/pages/atelier/courbe.js";

const L = (u, v) => ({ u, v, type: "lisse", rayon_mm: 0 });
const C = (u, v, r = 0) => ({ u, v, type: "coin", rayon_mm: r });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
// distance d'un point au chemin (segments, pas seulement échantillons)
function distChemin(p, chemin) {
  let m = Infinity;
  for (let i = 1; i < chemin.length; i++) {
    const [ax, ay] = chemin[i - 1], [bx, by] = chemin[i];
    const dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy;
    const t = n === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / n));
    m = Math.min(m, Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy)));
  }
  return m;
}
const finis = (ch) => ch.every(([u, v]) => Number.isFinite(u) && Number.isFinite(v));
const maxVirage = (ch) => {
  let m = 0;
  for (let i = 2; i < ch.length; i++) {
    const a = Math.atan2(ch[i - 1][1] - ch[i - 2][1], ch[i - 1][0] - ch[i - 2][0]);
    const b = Math.atan2(ch[i][1] - ch[i - 1][1], ch[i][0] - ch[i - 1][0]);
    let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d;
    m = Math.max(m, d);
  }
  return (m * 180) / Math.PI;
};

test("2 points : ligne droite de pas ≈ 1 mm", () => {
  const ch = echantillonnerCourbe([L(0, 0), L(10, 0)], false);
  assert.deepEqual(ch[0], [0, 0]);
  assert.deepEqual(ch[ch.length - 1], [10, 0]);
  assert.ok(ch.every(([, v]) => Math.abs(v) < 1e-9));
  assert.ok(ch.length >= 10 && ch.length <= 12);
});

test("ouverte : extrémités exactes, passe par chaque point lisse, pas de dépassement", () => {
  const pts = [L(0, 0), L(10, 10), L(20, 0), L(30, 10)];
  const ch = echantillonnerCourbe(pts, false, 0.25);
  assert.ok(dist(ch[0], [0, 0]) < 1e-9);
  assert.ok(dist(ch[ch.length - 1], [30, 10]) < 1e-9);
  for (const p of pts) assert.ok(distChemin([p.u, p.v], ch) < 0.05, `passe par ${p.u},${p.v}`);
  const [umin, umax, vmin, vmax] = [0, 30, 0, 10];
  const mu = (umax - umin) * 0.2, mv = (vmax - vmin) * 0.2;
  assert.ok(ch.every(([u, v]) => u >= umin - mu && u <= umax + mu && v >= vmin - mv && v <= vmax + mv));
});

test("fermée : le dernier échantillon retombe sur le premier et passe par tous les points", () => {
  const pts = [L(0, 0), L(10, 0), L(10, 10), L(0, 10)];
  const ch = echantillonnerCourbe(pts, true, 0.25);
  assert.ok(dist(ch[0], ch[ch.length - 1]) < 1e-9);
  for (const p of pts) assert.ok(distChemin([p.u, p.v], ch) < 0.05);
});

const CARRE = (r) => [C(0, 0, r), C(10, 0, r), C(10, 10, r), C(0, 10, r)];

test("carré à coins vifs (rayon 0) : chaque sommet est sur le chemin", () => {
  const ch = echantillonnerCourbe(CARRE(0), true, 0.25);
  for (const s of CARRE(0)) assert.ok(distChemin([s.u, s.v], ch) < 1e-9);
  assert.ok(maxVirage(ch) >= 80);
});

test("carré à coins arrondis (rayon 2) : le sommet est coupé et le virage est adouci", () => {
  const ch = echantillonnerCourbe(CARRE(2), true, 0.25);
  const minimum = 0.9 * 2 * (Math.SQRT2 - 1);
  for (const s of CARRE(2)) assert.ok(distChemin([s.u, s.v], ch) >= minimum, "coin coupé");
  assert.ok(maxVirage(ch) < 20, `virage max ${maxVirage(ch)}°`);
});

test("rayon démesuré (1000) : borné, fini, dans l'emprise du carré", () => {
  const ch = echantillonnerCourbe(CARRE(1000), true, 0.25);
  assert.ok(ch.length > 0 && finis(ch));
  assert.ok(ch.every(([u, v]) => u >= -1e-9 && u <= 10 + 1e-9 && v >= -1e-9 && v <= 10 + 1e-9));
});

test("dégénérés : confondus, identiques, alignés", () => {
  const a = echantillonnerCourbe([L(0, 0), L(0, 0), L(5, 0)], false);
  assert.deepEqual(a[0], [0, 0]); assert.deepEqual(a[a.length - 1], [5, 0]);
  assert.deepEqual(echantillonnerCourbe([L(1, 1), L(1, 1), L(1, 1)], false), []);
  assert.deepEqual(echantillonnerCourbe([], false), []);
  assert.deepEqual(echantillonnerCourbe([L(0, 0)], true), []);
  const droite = echantillonnerCourbe([L(0, 0), L(5, 0), L(10, 0)], false);
  assert.ok(finis(droite) && droite.every(([, v]) => Math.abs(v) < 1e-9));
  assert.ok(finis(a));
});

import { positionPoigneeRayon, rayonDepuisPosition, RAYON_MAX_MM } from "../js/pages/atelier/courbe.js";
const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);

test("poignée de rayon : à rayon 0 elle est à `décalage` du sommet sur la bissectrice", () => {
  const p = positionPoigneeRayon(CARRE(0), true, 0, 3);
  proche(p[0], 3 / Math.SQRT2); proche(p[1], 3 / Math.SQRT2);
});
test("poignée de rayon : à rayon 2 elle est à 2(√2−1) du sommet", () => {
  const p = positionPoigneeRayon(CARRE(2), true, 0);
  proche(Math.hypot(p[0], p[1]), 2 * (Math.SQRT2 - 1));
});
test("rayonDepuisPosition est l'inverse de positionPoigneeRayon", () => {
  for (const r of [1, 2, 4]) {
    const pts = CARRE(r);
    proche(rayonDepuisPosition(pts, true, 2, positionPoigneeRayon(pts, true, 2, 3), 3), r, 1e-6);
  }
});
test("rayonDepuisPosition : derrière le sommet 0, très loin borné à 500", () => {
  assert.equal(rayonDepuisPosition(CARRE(0), true, 0, [-5, -5]), 0);
  proche(rayonDepuisPosition(CARRE(0), true, 0, [5000, 5000]), 4.5, 1e-9);       // plafond géométrique : 45 % du côté de 10 mm
  const grand = [C(0, 0), C(5000, 0), C(5000, 5000), C(0, 5000)];
  assert.equal(rayonDepuisPosition(grand, true, 0, [5000, 5000]), RAYON_MAX_MM);
});
test("poignée de rayon : null pour un point lisse, un voisin confondu, une extrémité ouverte", () => {
  const lisses = [L(0, 0), L(10, 0), L(10, 10)];
  assert.equal(positionPoigneeRayon(lisses, true, 1), null);
  assert.equal(rayonDepuisPosition(lisses, true, 1, [1, 1]), null);
  assert.equal(positionPoigneeRayon([C(0, 0), C(0, 0), C(5, 5), C(9, 0)], false, 1), null);
  assert.equal(positionPoigneeRayon([C(0, 0), C(10, 0), C(10, 10)], false, 0), null);
});

test("poignée de rayon : un rayon stocké plus grand que le plafond géométrique place la poignée au plafond", () => {
  const p = positionPoigneeRayon(CARRE(1000), true, 0);
  const plafond = positionPoigneeRayon(CARRE(4.5), true, 0);
  proche(p[0], plafond[0]); proche(p[1], plafond[1]);
});
