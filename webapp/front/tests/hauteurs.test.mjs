import test from "node:test";
import assert from "node:assert/strict";
import { validerHauteurs } from "../js/pages/banc/hauteurs.js";
import { decimale } from "../js/format.js";

const MSG = "The travel Z must be smaller than the dispense Z (Z+ lowers the tip).";

test("déplacement plus petit que le dépôt : valide", () => assert.equal(validerHauteurs(56.6, 46.6), null));
test("déplacement plus grand : refusé avec le message du spec", () => assert.equal(validerHauteurs(56.6, 66.6), MSG));
test("déplacement égal : refusé", () => assert.equal(validerHauteurs(56.6, 56.6), MSG));
test("valeurs non numériques : refusé", () => assert.match(validerHauteurs(NaN, 1), /numbers/));

test("decimale : virgule et une décimale par défaut", () => {
  assert.equal(decimale(56.6), "56.6");
  assert.equal(decimale(320, 1), "320.0");
  assert.equal(decimale(1.2345, 2), "1.23");
});

import { validerVitesseDeplacement } from "../js/pages/banc/hauteurs.js";

test("vitesse de déplacement : bornes 1 à 100 mm/s", () => {
  assert.equal(validerVitesseDeplacement(30), null);
  assert.equal(validerVitesseDeplacement(100), null);
  assert.match(validerVitesseDeplacement(0), /between 1 and 100/);
  assert.match(validerVitesseDeplacement(101), /between 1 and 100/);
  assert.match(validerVitesseDeplacement(NaN), /number/);
});

import { zDepuisPosition } from "../js/pages/banc/hauteurs.js";
test("zDepuisPosition : Z lisible", () => assert.deepEqual(zDepuisPosition({ z_mm: 12.5 }), { z: 12.5 }));
test("zDepuisPosition : refuse null, erreur, texte, absent", () => {
  for (const p of [null, undefined, { erreur: "x" }, { z_mm: "1" }, {}, { z_mm: NaN }]) {
    const r = zDepuisPosition(p);
    assert.equal(r.z, undefined);
    assert.match(r.erreur, /^Robot position unreadable/);
  }
});
