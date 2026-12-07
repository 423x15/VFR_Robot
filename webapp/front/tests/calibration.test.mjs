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
test("résumé sans calibration", () => assert.deepEqual(resumeCalibration(null), { texte: "No calibration saved", niveau: "warn" }));
test("résumé : calibration sans zéro, avec zéro, plateau penché", () => {
  const c = { largeur_mm: 320, profondeur_mm: 300 };
  const sans = resumeCalibration(c);
  assert.match(sans.texte, /Table calibrated · 320.0 × 300.0 mm · table zero not measured/); assert.equal(sans.niveau, "warn");
  const ok = resumeCalibration({ ...c, plan_z: {} }, 0.3);
  assert.match(ok.texte, /table zero measured · tilt 0.30 mm/); assert.equal(ok.niveau, "ok");
  const penche = resumeCalibration({ ...c, plan_z: {} }, 1.4);
  assert.match(penche.texte, /check that the table is level/); assert.equal(penche.niveau, "warn");
});
test("coins avec Z : complets", () =>
  assert.equal(coinsComplets({ arriere_gauche: [0, 0, 50], arriere_droit: [320, 0, 50.1], avant_gauche: [0, 300, 49.9] }), true));

import { positionCoin, consigneCoin } from "../js/pages/banc/calibration.js";

test("positionCoin : position lisible", () => assert.deepEqual(positionCoin({ x_mm: 1, y_mm: 2, z_mm: 3 }), { xyz: [1, 2, 3] }));
test("positionCoin : refuse null, vide, erreur, NaN et texte", () => {
  for (const p of [null, undefined, {}, { erreur: "x" }, { x_mm: NaN, y_mm: 2, z_mm: 1 }, { x_mm: 1, y_mm: "2", z_mm: 1 }, { x_mm: 1, y_mm: 2 }]) {
    const r = positionCoin(p);
    assert.equal(r.xyz, undefined);
    assert.match(r.erreur, /^Robot position unreadable/);
  }
});
test("consigneCoin : une consigne par coin, vide si inconnu", () => {
  assert.match(consigneCoin("arriere_gauche"), /rear-left/);
  assert.match(consigneCoin("arriere_droit"), /rear-right/);
  assert.match(consigneCoin("avant_gauche"), /front-left/);
  assert.equal(consigneCoin("x"), "");
});
test("positionCoin : refuse une position périmée (robot encore en mouvement)", () =>
  assert.match(positionCoin({ x_mm: 1, y_mm: 2, z_mm: 3, perime: true }).erreur, /still moving/));
