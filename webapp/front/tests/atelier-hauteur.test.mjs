import test from "node:test";
import assert from "node:assert/strict";
import { reperesZ, zA, zParPoint } from "../js/pages/atelier/hauteur.js";
import { creerElementCourbe, creerElementCordon, recetteInitiale } from "../js/pages/atelier/modele.js";

const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);
const recette = { ...recetteInitiale(null), z_depot_mm: 50, z_deplacement_mm: 10 };
const cle = (u, v, z = undefined) => ({ u, v, type: "lisse", rayon_mm: 0, ...(z === undefined ? {} : { z_mm: z }) });

test("zA : aucun repère → défaut ; un seul → constant", () => {
  assert.equal(zA([], 0.4, 50), 50);
  assert.equal(zA([[0.3, 22]], 0, 50), 22);
  assert.equal(zA([[0.3, 22]], 1, 50), 22);
});
test("zA : interpolation linéaire, constant avant et après", () => {
  const r = [[0.2, 10], [0.8, 20]];
  proche(zA(r, 0.5, 0), 15); proche(zA(r, 0, 0), 10); proche(zA(r, 1, 0), 20);
  proche(zA(r, 0.35, 0), 12.5);
});
test("reperesZ : repères hors ordre triés, doublons fusionnés, pas de NaN", () => {
  const e = creerElementCordon({ id: "e1", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {} });
  e.profil_z = { reperes: [[0.8, 20], [0.2, 10], [0.2, 12], [0.5, 15]] };
  const r = reperesZ(e);
  assert.deepEqual(r.map((x) => x[0]), [0.2, 0.5, 0.8]);
  assert.equal(r[0][1], 12);
  assert.ok(r.every(([f, z]) => Number.isFinite(f) && Number.isFinite(z)));
  assert.deepEqual(reperesZ(creerElementCordon({ id: "e2", forme: "ligne", chemin: [[0, 0], [1, 0]], params: {} })), []);
});
test("reperesZ d'une courbe : les points clés qui ont un Z, à leur fraction du chemin", () => {
  const e = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0, 10), cle(50, 0), cle(100, 0, 30)], ferme: false });
  const r = reperesZ(e);
  assert.equal(r.length, 2);
  proche(r[0][0], 0, 1e-3); proche(r[1][0], 1, 1e-3);
  assert.deepEqual(r.map((x) => x[1]), [10, 30]);
});
test("zParPoint : null sans repère, un Z par point avec", () => {
  const sans = creerElementCordon({ id: "e1", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {} });
  assert.equal(zParPoint(sans, recette), null);
  const e = creerElementCourbe({ id: "e2", pointsCles: [cle(0, 0, 10), cle(50, 0), cle(100, 0, 30)], ferme: false });
  const z = zParPoint(e, recette);
  assert.equal(z.length, e.chemin.length);
  proche(z[0], 10, 1e-6); proche(z[z.length - 1], 30, 1e-6);
  proche(z[Math.floor(z.length / 2)], 20, 0.5);
  assert.deepEqual([...z], [...z].sort((a, b) => a - b));
});
test("zParPoint : un seul repère = Z constant sur tout le cordon", () => {
  const e = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0), cle(50, 0, 22), cle(100, 0)], ferme: false });
  assert.ok(zParPoint(e, recette).every((z) => z === 22));
});
test("zParPoint : un point n'a pas de Z variable", () => {
  assert.equal(zParPoint({ type: "point", x: 1, y: 1 }, recette), null);
});

import { fractionDepuisClic, alerteHauteur, stationsZ, courbeZ } from "../js/pages/atelier/hauteur.js";

test("fractionDepuisClic : fraction proche du clic, null hors tolérance", () => {
  const e = creerElementCordon({ id: "e1", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {} });
  proche(fractionDepuisClic(e, 25, 3, 6), 0.25);
  assert.equal(fractionDepuisClic(e, 25, 30, 6), null);
});
test("alerteHauteur : message anglais si un repère n'est pas sous le Z de déplacement", () => {
  assert.equal(alerteHauteur([[0, 20], [1, 30]], 10), null);
  assert.equal(alerteHauteur([], 10), null);
  assert.match(alerteHauteur([[0, 20], [1, 8]], 10), /^Height 8 mm is not below the travel Z \(10 mm\)/);
  assert.match(alerteHauteur([[0.5, 10]], 10), /not below/);
});
test("stationsZ : courbe = points clés marqués (clé de poignée id#i), autre = repères (id#z<i>), avec Z et position", () => {
  const c = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0, 10), cle(50, 0), cle(100, 0, 30)], ferme: false });
  const sc = stationsZ(c);
  assert.deepEqual(sc.map((s) => [s.cle, s.z, s.ref]), [["e1#0", 10, { index: 0 }], ["e1#2", 30, { index: 2 }]]);
  assert.deepEqual([sc[1].u, sc[1].v], [100, 0]);
  const l = creerElementCordon({ id: "e2", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {} });
  l.profil_z = { reperes: [[0.25, 12], [0.75, 18]] };
  const sl = stationsZ(l);
  assert.deepEqual(sl.map((s) => [s.cle, s.z, s.ref]), [["e2#z0", 12, { i: 0 }], ["e2#z1", 18, { i: 1 }]]);
  proche(sl[0].u, 25); proche(sl[1].u, 75);
  assert.deepEqual(stationsZ(creerElementCordon({ id: "e3", forme: "ligne", chemin: [[0, 0], [1, 0]], params: {} })), []);
});
test("courbeZ : n+1 échantillons [fraction, Z], Z de la recette sans repère", () => {
  const e = creerElementCordon({ id: "e1", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {} });
  const c = courbeZ(e, recette, 10);
  assert.equal(c.length, 11);
  assert.ok(c.every(([, z]) => z === 50));
  e.profil_z = { reperes: [[0, 10], [1, 30]] };
  const d = courbeZ(e, recette, 10);
  proche(d[5][1], 20); proche(d[0][1], 10); proche(d[10][1], 30);
});
