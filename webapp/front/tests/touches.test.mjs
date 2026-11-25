import test from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, libelleLiaison, nomTouche, validerBrouillon } from "../js/pages/manuel/touches.js";

test("dix actions libellées", () => assert.equal(Object.keys(ACTIONS).length, 10));
test("nomTouche", () => {
  assert.equal(nomTouche("KeyS"), "S");
  assert.equal(nomTouche("ArrowUp"), "Haut");
  assert.equal(nomTouche("Space"), "Espace");
  assert.equal(nomTouche("Equal"), "+");
  assert.equal(nomTouche("Minus"), "−");
  assert.equal(nomTouche("F5"), "F5");
});
test("libelleLiaison pour chaque action", () => {
  assert.equal(libelleLiaison({ action: "robot_continu", params: { axe: "Y", sens: 1 } }), "Robot Y+ (continu)");
  assert.equal(libelleLiaison({ action: "robot_pas", params: { axe: "Z", sens: -1 } }), "Robot Z− (un pas)");
  assert.equal(libelleLiaison({ action: "doseur_maintenu", params: { tension_v: 6 } }), "Doseur (maintenu)");
  assert.equal(libelleLiaison({ action: "doseur_retrait", params: {} }), "Retrait");
  assert.equal(libelleLiaison({ action: "niveau_suivant", params: {} }), "Vitesse suivante");
  assert.equal(libelleLiaison({ action: "pas_suivant", params: {} }), "Mode pas à pas / continu");
  assert.equal(libelleLiaison({ action: "dosage_start", params: {} }), "Start dosage");
  assert.equal(libelleLiaison({ action: "dosage_stop", params: {} }), "Stop dosage");
  assert.equal(libelleLiaison({ action: "debit_plus", params: {} }), "Débit +");
  assert.equal(libelleLiaison({ action: "debit_moins", params: {} }), "Débit −");
});
test("validerBrouillon : défauts valides, doublon et Échap refusés", () => {
  const ok = [{ touche: "KeyA", action: "doseur_retrait", params: {} }, { touche: "KeyB", action: "dosage_stop", params: {} }];
  assert.equal(validerBrouillon(ok), null);
  assert.match(validerBrouillon([...ok, { touche: "KeyA", action: "debit_plus", params: {} }]), /déjà utilisée/);
  assert.match(validerBrouillon([{ touche: "Escape", action: "debit_plus", params: {} }]), /Échap/);
});
