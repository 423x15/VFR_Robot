import test from "node:test";
import assert from "node:assert/strict";
import { coinsComplets, resumeCalibration, NOMS_COINS } from "../js/pages/banc/calibration.js";

test("les trois coins attendus", () => assert.deepEqual(NOMS_COINS, ["arriere_gauche", "arriere_droit", "avant_gauche"]));
test("aucun coin : incomplet", () => assert.equal(coinsComplets({}), false));
test("deux coins : incomplet", () => assert.equal(coinsComplets({ arriere_gauche: [0, 0], arriere_droit: [320, 0] }), false));
test("trois coins numériques : complet", () =>
  assert.equal(coinsComplets({ arriere_gauche: [0, 0], arriere_droit: [320, 0], avant_gauche: [0, 300] }), true));
test("un coin non numérique : incomplet", () =>
  assert.equal(coinsComplets({ arriere_gauche: [0, 0], arriere_droit: [320, "x"], avant_gauche: [0, 300] }), false));
test("résumé sans calibration", () => assert.equal(resumeCalibration(null), "No calibration saved"));
test("résumé avec calibration", () =>
  assert.match(resumeCalibration({ largeur_mm: 320, profondeur_mm: 300 }), /Table calibrated · 320.0 × 300.0 mm/));

import { positionCoin, consigneCoin } from "../js/pages/banc/calibration.js";

test("positionCoin : position lisible", () => assert.deepEqual(positionCoin({ x_mm: 1, y_mm: 2, z_mm: 3 }), { xy: [1, 2] }));
test("positionCoin : refuse null, vide, erreur, NaN et texte", () => {
  for (const p of [null, undefined, {}, { erreur: "x" }, { x_mm: NaN, y_mm: 2 }, { x_mm: 1, y_mm: "2" }]) {
    const r = positionCoin(p);
    assert.equal(r.xy, undefined);
    assert.match(r.erreur, /^Robot position unreadable/);
  }
});
test("consigneCoin : une consigne par coin, vide si inconnu", () => {
  assert.match(consigneCoin("arriere_gauche"), /rear-left/);
  assert.match(consigneCoin("arriere_droit"), /rear-right/);
  assert.match(consigneCoin("avant_gauche"), /front-left/);
  assert.equal(consigneCoin("x"), "");
});
