import test from "node:test";
import assert from "node:assert/strict";
import { borner, ajuster, formater, debitInitial, PAS_DEBIT_V } from "../js/pages/manuel/debit.js";

test("pas de 0,1 V", () => assert.equal(PAS_DEBIT_V, 0.1));
test("borner : plage et non numérique", () => {
  assert.equal(borner(12), 10);
  assert.equal(borner(-1), 0);
  assert.equal(borner("x"), 0);
  assert.equal(borner(NaN), 0);
  assert.equal(borner(undefined), 0);
  assert.equal(borner(3.04), 3);
});
test("ajuster : bornes et pas d'erreur de flottant", () => {
  assert.equal(ajuster(9.95, 1), 10);
  assert.equal(ajuster(0, -1), 0);
  assert.equal(ajuster(3, 1), 3.1);
  assert.equal(ajuster(0.3, 1), 0.4);
});
test("formater : virgule et une décimale", () => {
  assert.equal(formater(3), "3,0");
  assert.equal(formater(7.25), "7,3");
});
test("debitInitial : état, puis première touche maintenue, puis 3", () => {
  const touches = [{ action: "robot_continu", params: {} }, { action: "doseur_maintenu", params: { tension_v: 6 } }];
  assert.equal(debitInitial({ doseur: { debit_v: 4.2 } }, touches), 4.2);
  assert.equal(debitInitial({ doseur: { debit_v: null } }, touches), 6);
  assert.equal(debitInitial(null, touches), 6);
  assert.equal(debitInitial(null, []), 3);
});
