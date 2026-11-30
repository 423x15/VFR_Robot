import test from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, libelleLiaison, nomTouche, validerBrouillon } from "../js/pages/manuel/touches.js";

test("dix actions libellées", () => assert.equal(Object.keys(ACTIONS).length, 10));
test("nomTouche", () => {
  assert.equal(nomTouche("KeyS"), "S");
  assert.equal(nomTouche("ArrowUp"), "Up");
  assert.equal(nomTouche("Space"), "Space");
  assert.equal(nomTouche("Equal"), "+");
  assert.equal(nomTouche("Minus"), "−");
  assert.equal(nomTouche("F5"), "F5");
});
test("libelleLiaison pour chaque action", () => {
  assert.equal(libelleLiaison({ action: "robot_continu", params: { axe: "Y", sens: 1 } }), "Robot Y+ (continuous)");
  assert.equal(libelleLiaison({ action: "robot_pas", params: { axe: "Z", sens: -1 } }), "Robot Z− (one step)");
  assert.equal(libelleLiaison({ action: "doseur_maintenu", params: { tension_v: 6 } }), "Dispenser (held)");
  assert.equal(libelleLiaison({ action: "doseur_retrait", params: {} }), "Suck-back");
  assert.equal(libelleLiaison({ action: "niveau_suivant", params: {} }), "Next speed");
  assert.equal(libelleLiaison({ action: "pas_suivant", params: {} }), "Step by step / continuous mode");
  assert.equal(libelleLiaison({ action: "dosage_start", params: {} }), "Start dispensing");
  assert.equal(libelleLiaison({ action: "dosage_stop", params: {} }), "Stop dispensing");
  assert.equal(libelleLiaison({ action: "debit_plus", params: {} }), "Flow +");
  assert.equal(libelleLiaison({ action: "debit_moins", params: {} }), "Flow −");
});
test("validerBrouillon : défauts valides, doublon et Échap refusés", () => {
  const ok = [{ touche: "KeyA", action: "doseur_retrait", params: {} }, { touche: "KeyB", action: "dosage_stop", params: {} }];
  assert.equal(validerBrouillon(ok), null);
  assert.match(validerBrouillon([...ok, { touche: "KeyA", action: "debit_plus", params: {} }]), /already used/);
  assert.match(validerBrouillon([{ touche: "Escape", action: "debit_plus", params: {} }]), /Esc/);
});
