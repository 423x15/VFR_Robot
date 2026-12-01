import test from "node:test";
import assert from "node:assert/strict";
import { formeDepuisGeste, echantillonner, pointsHorsPlateau } from "../js/pages/atelier/formes.js";

const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("ligne : deux points et la longueur", () => {
  const f = formeDepuisGeste("ligne", [0, 0], [100, 0]);
  assert.equal(f.forme, "ligne");
  assert.deepEqual(f.chemin, [[0, 0], [100, 0]]);
  assert.equal(f.params.longueur, 100);
});

test("rectangle : courbe fermée à 4 coins vifs, premier = dernier = p0", () => {
  const f = formeDepuisGeste("rectangle", [10, 10], [30, 20]);
  assert.equal(f.forme, "courbe");
  assert.equal(f.params.modele, "rectangle");
  assert.equal(f.params.ferme, true);
  assert.deepEqual(f.params.points_cles.map((k) => [k.u, k.v, k.type, k.rayon_mm]),
    [[10, 10, undefined, 0], [30, 10, undefined, 0], [30, 20, undefined, 0], [10, 20, undefined, 0]]);
  assert.deepEqual(f.chemin[0], [10, 10]);
  assert.deepEqual(f.chemin[f.chemin.length - 1], [10, 10]);
  for (const [u, v] of [[30, 10], [30, 20], [10, 20]]) assert.ok(f.chemin.some((p) => Math.hypot(p[0] - u, p[1] - v) < 1e-9));
  assert.equal(f.params.largeur, 20);
  assert.equal(f.params.hauteur, 10);
});

test("cercle : 65 points à égale distance du centre", () => {
  const f = formeDepuisGeste("cercle", [50, 50], [90, 50]);
  assert.equal(f.chemin.length, 65);
  assert.equal(f.params.rayon, 40);
  for (const [u, v] of f.chemin) proche(Math.hypot(u - 50, v - 50), 40);
});

test("cercle : le tracé démarre en haut du cercle (la pastille d'ordre s'y place, comme la maquette)", () => {
  const f = formeDepuisGeste("cercle", [50, 50], [90, 50]);
  proche(f.chemin[0][0], 50); proche(f.chemin[0][1], 10);
});

test("spirale : part du centre, rayon croissant, finit au rayon demandé", () => {
  const f = formeDepuisGeste("spirale", [50, 50], [80, 50]);
  const r = f.chemin.map(([u, v]) => Math.hypot(u - 50, v - 50));
  proche(r[0], 0);
  proche(r[r.length - 1], 30);
  for (let i = 1; i < r.length; i++) assert.ok(r[i] >= r[i - 1] - 1e-9);
});

test("sinusoïde : va de p0 à p1, amplitude = longueur / 10", () => {
  const f = formeDepuisGeste("sinusoide", [0, 0], [100, 0]);
  proche(f.chemin[0][0], 0); proche(f.chemin[0][1], 0);
  const d = f.chemin[f.chemin.length - 1];
  proche(d[0], 100); proche(d[1], 0, 1e-9);
  const vmax = Math.max(...f.chemin.map((p) => Math.abs(p[1])));
  assert.ok(Math.abs(vmax - 10) < 0.1);
});

test("geste de longueur nulle ou outil inconnu : null", () => {
  for (const o of ["ligne", "rectangle", "cercle", "spirale", "sinusoide"]) assert.equal(formeDepuisGeste(o, [5, 5], [5, 5]), null);
  assert.equal(formeDepuisGeste("gomme", [0, 0], [10, 10]), null);
});

test("échantillonner : ≈ 1 point par mm, premier et dernier conservés", () => {
  const pts = Array.from({ length: 1001 }, (_, i) => [i * 0.1, 0]);
  const e = echantillonner(pts, 1);
  assert.deepEqual(e[0], [0, 0]);
  proche(e[e.length - 1][0], 100);
  assert.ok(e.length >= 100 && e.length <= 102, `longueur ${e.length}`);
  assert.deepEqual(echantillonner([[1, 1]], 1), [[1, 1]]);
});

test("pointsHorsPlateau : indices hors plateau, le bord est dedans", () => {
  assert.deepEqual(pointsHorsPlateau([[0, 0], [320, 300], [321, 10], [5, -1]], 320, 300), [2, 3]);
});

import { cheminSinusoide } from "../js/pages/atelier/formes.js";
test("sinusoïde : geste par défaut → params amplitude 10 et 4 périodes", () => {
  const f = formeDepuisGeste("sinusoide", [0, 0], [100, 0]);
  assert.equal(f.params.amplitude, 10);
  assert.equal(f.params.periodes, 4);
});
test("cheminSinusoide : amplitude et périodes réglables, extrémités exactes", () => {
  const ch = cheminSinusoide([0, 0], [100, 0], { amplitude: 20, periodes: 2 });
  assert.deepEqual(ch[0], [0, 0]);
  const d = ch[ch.length - 1];
  assert.ok(Math.abs(d[0] - 100) < 1e-9 && Math.abs(d[1]) < 1e-9);
  assert.ok(Math.abs(Math.max(...ch.map((p) => Math.abs(p[1]))) - 20) < 0.2);
});

import { poigneesSinusoide, amplitudeDepuisPosition, periodesDepuisPosition } from "../js/pages/atelier/formes.js";
const sinus = () => formeDepuisGeste("sinusoide", [0, 0], [100, 0]);
const proche2 = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);

test("poignées de sinusoïde : amplitude sur la première crête, période au bout de la première période", () => {
  const f = sinus();
  const h = Object.fromEntries(poigneesSinusoide(f.chemin, f.params).map((x) => [x.id, x]));
  proche2(h.a.u, 6.25); proche2(h.a.v, 10);
  proche2(h.p.u, 25); proche2(h.p.v, 0);
});
test("amplitudeDepuisPosition : distance à la droite, bornée 0–100", () => {
  const f = sinus();
  proche2(amplitudeDepuisPosition(f.chemin, [10, 30]), 30);
  proche2(amplitudeDepuisPosition(f.chemin, [10, -30]), 30);
  assert.equal(amplitudeDepuisPosition(f.chemin, [10, 5000]), 100);
});
test("periodesDepuisPosition : round(L/λ) borné 1–50", () => {
  const f = sinus();
  assert.equal(periodesDepuisPosition(f.chemin, [50, 0]), 2);
  assert.equal(periodesDepuisPosition(f.chemin, [20, 0]), 5);
  assert.equal(periodesDepuisPosition(f.chemin, [0.5, 0]), 50);
  assert.equal(periodesDepuisPosition(f.chemin, [-5, 0]), 50);
  assert.equal(periodesDepuisPosition(f.chemin, [500, 0]), 1);
});
