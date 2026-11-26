import test from "node:test";
import assert from "node:assert/strict";
import { pointSurChemin, couleurTension, echantillonnerChemin, segmentsColores } from "../js/pages/atelier/debit-trace.js";
import { poigneesProfil } from "../js/pages/atelier/profils.js";

const proche = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("pointSurChemin : fraction de la longueur du parcours, bornée", () => {
  const l = [[0, 0], [100, 0]];
  assert.deepEqual(pointSurChemin(l, 0), [0, 0]);
  assert.deepEqual(pointSurChemin(l, 0.25), [25, 0]);
  assert.deepEqual(pointSurChemin(l, 5), [100, 0]);
  const coude = [[0, 0], [100, 0], [100, 100]];          // 200 mm : la moitié est au coude
  const m = pointSurChemin(coude, 0.5); proche(m[0], 100); proche(m[1], 0);
  const t = pointSurChemin(coude, 0.75); proche(t[0], 100); proche(t[1], 50);
  assert.deepEqual(pointSurChemin([[3, 4]], 0.5), [3, 4]);
});

test("couleurTension : bornée 0–10 V, deux extrémités distinctes", () => {
  assert.match(couleurTension(3), /^hsl\(/);
  assert.notEqual(couleurTension(0), couleurTension(10));
  assert.equal(couleurTension(-5), couleurTension(0));
  assert.equal(couleurTension(50), couleurTension(10));
  assert.equal(couleurTension(Number.NaN), couleurTension(0));
});

test("échantillonnerChemin : un point au moins tous les pas mm, extrémités conservées", () => {
  const e = echantillonnerChemin([[0, 0], [100, 0]], 2);
  assert.equal(e.length, 51);
  assert.deepEqual(e[0], [0, 0]); assert.deepEqual(e[50], [100, 0]);
  assert.deepEqual(echantillonnerChemin([[1, 1]], 2), [[1, 1]]);
});

test("segmentsColores : constant = un seul groupe ; rampe 0→10 = beaucoup de groupes continus", () => {
  const l = [[0, 0], [100, 0]];
  const c = segmentsColores(l, { type: "constant", debit_v: 3 }, 100);
  assert.equal(c.length, 1); assert.equal(c[0].v, 3); assert.equal(c[0].points.length, 51);
  const r = segmentsColores(l, { type: "rampe", debut_v: 0, fin_v: 10 }, 100);
  assert.ok(r.length >= 20, `groupes ${r.length}`);
  assert.ok(r[0].v < r.at(-1).v);
  for (let i = 1; i < r.length; i++) assert.deepEqual(r[i].points[0], r[i - 1].points.at(-1));    // pas de trou entre groupes
  assert.deepEqual(r[0].points[0], [0, 0]); assert.deepEqual(r.at(-1).points.at(-1), [100, 0]);
});

test("poigneesProfil : nœuds du profil perso, extrémités de la rampe, milieu du constant, rien pour le sinus", () => {
  assert.deepEqual(poigneesProfil({ type: "perso", noeuds: [[0, 2], [0.5, 8], [1, 4]] }), [[0, 0, 2], [1, 0.5, 8], [2, 1, 4]]);
  assert.deepEqual(poigneesProfil({ type: "rampe", debut_v: 2, fin_v: 6 }), [[0, 0, 2], [1, 1, 6]]);
  assert.deepEqual(poigneesProfil({ type: "constant", debit_v: 3 }), [[0, 0.5, 3]]);
  assert.deepEqual(poigneesProfil({ type: "sinus", min_v: 2, max_v: 6, periode_mm: 20 }), []);
});
