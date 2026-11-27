import test from "node:test";
import assert from "node:assert/strict";
import { demander, prendre } from "../js/pages/recettes/intention.js";

test("intention : null au départ, rendue une seule fois, actions inconnues ignorées", () => {
  assert.equal(prendre(), null);
  demander("simuler");
  assert.equal(prendre(), "simuler");
  assert.equal(prendre(), null);
  demander("detruire");
  assert.equal(prendre(), null);
});
