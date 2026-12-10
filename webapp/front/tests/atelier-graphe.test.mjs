import test from "node:test";
import assert from "node:assert/strict";
import { largeurAile, traceRampe } from "../js/pages/atelier/graphe.js";

test("ailes des rampes : nulles sans recouvrement, proportionnées mais toujours lisibles et sans écraser le graphe", () => {
  assert.equal(largeurAile(null, 200, 260), 0);
  assert.equal(largeurAile({ mm: 0 }, 200, 260), 0);
  assert.equal(largeurAile({ mm: 1 }, 2000, 260), 34);
  assert.equal(largeurAile({ mm: 200 }, 200, 260), 70);
  assert.ok(Math.abs(largeurAile({ mm: 50 }, 150, 260) - 52) < 1e-9);      // 260 × 50 / 250
});

test("tracé d'une rampe : de 0 V au débit de la jonction, bombé quand la courbure est positive", () => {
  const droit = traceRampe(0, 3), bombe = traceRampe(3, 3);
  assert.deepEqual(droit[0], [0, 0]); assert.deepEqual(droit.at(-1), [1, 3]);
  const milieu = (t) => t[Math.floor(t.length / 2)][1];
  assert.ok(Math.abs(milieu(droit) - 1.5) < 1e-9 && milieu(bombe) > 1.9);
});
