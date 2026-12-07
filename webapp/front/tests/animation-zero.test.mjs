import test from "node:test";
import assert from "node:assert/strict";
import { phaseAnimation, HAUTEUR_DEPART_MM } from "../js/pages/banc/animation-zero-pure.js";

test("phaseAnimation : descend, touche, remonte, puis coin suivant", () => {
  assert.deepEqual(phaseAnimation(0, 3), { coin: 0, hauteur: HAUTEUR_DEPART_MM, contact: false });
  assert.equal(phaseAnimation(1.5, 3).contact, true);
  assert.equal(phaseAnimation(1.5, 3).coin, 0);
  assert.equal(phaseAnimation(2.6, 3).coin, 1);
  assert.equal(phaseAnimation(2.5 * 3 + 0.1, 3).coin, 0);          // boucle
  assert.equal(phaseAnimation(5, 1).coin, 0);
});
