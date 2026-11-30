import test from "node:test";
import assert from "node:assert/strict";
import { validerHauteurs } from "../js/pages/banc/hauteurs.js";
import { validerZone } from "../js/pages/banc/zone.js";
import { decimale } from "../js/format.js";

const MSG = "Le Z de déplacement doit être plus petit que le Z de dépôt (Z+ fait descendre la pointe).";

test("déplacement plus petit que le dépôt : valide", () => assert.equal(validerHauteurs(56.6, 46.6), null));
test("déplacement plus grand : refusé avec le message du spec", () => assert.equal(validerHauteurs(56.6, 66.6), MSG));
test("déplacement égal : refusé", () => assert.equal(validerHauteurs(56.6, 56.6), MSG));
test("valeurs non numériques : refusé", () => assert.match(validerHauteurs(NaN, 1), /nombres/));

test("zone 0–320 × 0–300 acceptée", () => assert.equal(validerZone({ x_min: 0, x_max: 320, y_min: 0, y_max: 300 }), null));
test("zone avec min >= max refusée", () => {
  assert.match(validerZone({ x_min: 100, x_max: 50, y_min: 0, y_max: 300 }), /X min/);
  assert.match(validerZone({ x_min: 0, x_max: 320, y_min: 300, y_max: 300 }), /Y min/);
});
test("zone non numérique refusée", () => assert.match(validerZone({ x_min: "a", x_max: 320, y_min: 0, y_max: 300 }), /nombres/));

test("decimale : virgule et une décimale par défaut", () => {
  assert.equal(decimale(56.6), "56,6");
  assert.equal(decimale(320, 1), "320,0");
  assert.equal(decimale(1.2345, 2), "1,23");
});

import { validerVitesseDeplacement } from "../js/pages/banc/hauteurs.js";

test("vitesse de déplacement : bornes 1 à 100 mm/s", () => {
  assert.equal(validerVitesseDeplacement(30), null);
  assert.equal(validerVitesseDeplacement(100), null);
  assert.match(validerVitesseDeplacement(0), /entre 1 et 100/);
  assert.match(validerVitesseDeplacement(101), /entre 1 et 100/);
  assert.match(validerVitesseDeplacement(NaN), /nombre/);
});
