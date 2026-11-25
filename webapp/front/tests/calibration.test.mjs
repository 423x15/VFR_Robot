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
test("résumé sans calibration", () => assert.equal(resumeCalibration(null), "Aucune calibration enregistrée"));
test("résumé avec calibration", () =>
  assert.match(resumeCalibration({ largeur_mm: 320, profondeur_mm: 300 }), /Plateau calibré · 320,0 × 300,0 mm/));
