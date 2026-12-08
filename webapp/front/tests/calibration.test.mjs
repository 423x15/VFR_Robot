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

import { coinsEnregistres, texteCoin } from "../js/pages/banc/calibration.js";

test("coinsEnregistres : reprend les coins de la calibration enregistrée", () => {
  const c = { coins_robot: { arriere_gauche: [0, 0, 70], arriere_droit: [0, 300, 70.5], avant_gauche: [300, 0, 69.8] } };
  assert.deepEqual(coinsEnregistres(c), c.coins_robot);
});
test("coinsEnregistres : rien sans calibration, ignore un coin illisible", () => {
  assert.deepEqual(coinsEnregistres(null), {});
  assert.deepEqual(coinsEnregistres({}), {});
  assert.deepEqual(coinsEnregistres({ coins_robot: { arriere_gauche: [0, "a", 1], avant_gauche: [1, 2, 3], autre: [1, 2, 3] } }),
    { avant_gauche: [1, 2, 3] });
});
test("texteCoin : X Y Z, ou X Y pour un ancien coin sans Z", () => {
  assert.equal(texteCoin([12, 34.5, 70]), "X 12.0  Y 34.5  Z 70.00");
  assert.equal(texteCoin([12, 34.5]), "X 12.0  Y 34.5");
});

// ---- Mesure du zéro seul (le plateau ne bouge pas : le robot va lui-même aux coins, on ne règle que Z)
import { coinSuivantZ, zReferenceMesure, verifierAuCoin, peutMesurerZSeul } from "../js/pages/banc/calibration.js";

test("Z seul : coins dans l'ordre, puis plus rien", () => {
  assert.equal(coinSuivantZ({}), "arriere_gauche");
  assert.equal(coinSuivantZ({ arriere_gauche: 55 }), "arriere_droit");
  assert.equal(coinSuivantZ({ arriere_gauche: 55, arriere_droit: 56, avant_gauche: 55.5 }), null);
});
test("Z seul : référence = Z le plus haut mesuré (le plus petit), null sans mesure", () => {
  assert.equal(zReferenceMesure({}), null);
  assert.equal(zReferenceMesure({ arriere_gauche: 55, arriere_droit: 54.2 }), 54.2);
});
test("Z seul : possible seulement avec les trois coins XY enregistrés", () => {
  assert.equal(peutMesurerZSeul(null), false);
  assert.equal(peutMesurerZSeul({ coins_robot: { arriere_gauche: [1, 2], arriere_droit: [1, 200] } }), false);
  assert.equal(peutMesurerZSeul({ coins_robot: { arriere_gauche: [1, 2], arriere_droit: [1, 200], avant_gauche: [200, 2, 50] } }), true);
});
test("Z seul : la pointe doit être au-dessus du coin, position fraîche", () => {
  const coin = [20, 30];
  assert.deepEqual(verifierAuCoin({ x_mm: 20.3, y_mm: 29.8, z_mm: 55.12 }, coin), { z: 55.12 });
  assert.match(verifierAuCoin({ x_mm: 25, y_mm: 30, z_mm: 55 }, coin).erreur, /not above the corner/);
  assert.match(verifierAuCoin({ x_mm: 20, y_mm: 30, z_mm: 55, perime: true }, coin).erreur, /still moving/);
  assert.match(verifierAuCoin({ erreur: "timeout" }, coin).erreur, /unreadable/);
});
