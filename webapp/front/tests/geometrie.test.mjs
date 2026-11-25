import test from "node:test";
import assert from "node:assert/strict";
import { vuePlateau } from "../js/pages/manuel/geometrie.js";

const limites = { x: [0, 300], y: [0, 320], z: [0, 100] };
const calib = { coins_robot: { arriere_gauche: [10, 20], arriere_droit: [10, 220], avant_gauche: [210, 20] } };

test("la course donne la vue : horizontal = Y, vertical = X", () =>
  assert.deepEqual(vuePlateau({ limites }).vue, { x: 0, y: 0, w: 320, h: 300 }));
test("sans calibration : pas de polygone ; sans position : pas de point", () => {
  const v = vuePlateau({ limites, calibration: null, position: null });
  assert.equal(v.polygone, null);
  assert.equal(v.point, null);
});
test("calibration : quatre coins dont le quatrième est déduit", () =>
  assert.deepEqual(vuePlateau({ limites, calibration: calib }).polygone, [[20, 10], [220, 10], [220, 210], [20, 210]]));
test("position : point (Y, X)", () =>
  assert.deepEqual(vuePlateau({ limites, position: { x_mm: 124.5, y_mm: 88 } }).point, [88, 124.5]));
test("position illisible ou en erreur : pas de point", () => {
  assert.equal(vuePlateau({ limites, position: { erreur: "liaison" } }).point, null);
  assert.equal(vuePlateau({ limites, position: { x_mm: "a", y_mm: 1 } }).point, null);
});
test("limites absentes : course par défaut du JR3303N-BC", () =>
  assert.deepEqual(vuePlateau({}).vue, { x: 0, y: 0, w: 320, h: 300 }));

import { graduations } from "../js/pages/manuel/geometrie.js";

test("graduations : multiples de 50 mm strictement dans la course, horizontal = Y, vertical = X", () => {
  const g = graduations({ x: [0, 300], y: [0, 320] }, 50);
  assert.deepEqual(g.horizontales, [50, 100, 150, 200, 250, 300]);
  assert.deepEqual(g.verticales, [50, 100, 150, 200, 250]);
});
test("graduations : course par défaut", () =>
  assert.deepEqual(graduations(undefined, 100).verticales, [100, 200]));
