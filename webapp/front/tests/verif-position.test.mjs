import test from "node:test";
import assert from "node:assert/strict";
import { etapesVerif } from "../js/pages/atelier/verif-position.js";

test("vérification : coin A puis coin B, consignes glisser puis tourner", () => {
  const e = etapesVerif([[10, 20], [60, 70]]);
  assert.deepEqual(e.map((x) => x.point), [[10, 20], [60, 70]]);
  assert.match(e[0].consigne, /Slide/); assert.match(e[1].consigne, /Turn/);
});
