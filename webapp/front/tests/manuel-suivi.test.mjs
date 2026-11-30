import test from "node:test";
import assert from "node:assert/strict";
import { cibleRobot, pointSvg, cibleBornee, peutAttraper, messageSuivi, creerLimiteur, RAYON_SAISIE_PX } from "../js/pages/manuel/suivi.js";

test("repère : horizontal = Y du robot, vertical = X", () => {
  assert.deepEqual(cibleRobot(120, 80), { x_mm: 80, y_mm: 120 });
  assert.deepEqual(pointSvg({ x_mm: 80, y_mm: 120 }), [120, 80]);
});

test("cible ramenée à la course du robot", () => {
  const limites = { x: [0, 300], y: [0, 320] };
  assert.deepEqual(cibleBornee({ x_mm: -5, y_mm: 400 }, limites), { x_mm: 0, y_mm: 320 });
  assert.deepEqual(cibleBornee({ x_mm: 150, y_mm: 100 }, limites), { x_mm: 150, y_mm: 100 });
  assert.deepEqual(cibleBornee({ x_mm: 999, y_mm: -1 }, undefined), { x_mm: 300, y_mm: 0 });     // course par défaut
});

test("on n'attrape le point rouge que de près", () => {
  assert.equal(peutAttraper([100, 100], [110, 105]), true);
  assert.equal(peutAttraper([100, 100], [100 + RAYON_SAISIE_PX + 1, 100]), false);
  assert.equal(peutAttraper(null, [1, 1]), false);
});

test("message de suivi : refusé si la cible n'est pas un nombre", () => {
  assert.deepEqual(messageSuivi({ x_mm: 10, y_mm: 20 }), { type: "suivi", x: 10, y: 20 });
  assert.equal(messageSuivi({ x_mm: NaN, y_mm: 1 }), null);
  assert.equal(messageSuivi(null), null);
});

test("limiteur : au plus un envoi par période, la dernière cible est reprise par le rappel", () => {
  const l = creerLimiteur(40);
  assert.deepEqual(l.deposer({ x_mm: 1, y_mm: 1 }, 0), { type: "suivi", x: 1, y: 1 });
  assert.equal(l.deposer({ x_mm: 2, y_mm: 2 }, 10), null);                       // trop tôt
  assert.equal(l.deposer({ x_mm: 3, y_mm: 3 }, 20), null);
  assert.deepEqual(l.rappeler(100), { type: "suivi", x: 3, y: 3 });              // la plus récente
  assert.deepEqual(l.deposer({ x_mm: 4, y_mm: 4 }, 150), { type: "suivi", x: 4, y: 4 });
  l.vider();
  assert.equal(l.rappeler(200), null);                                           // plus rien à renvoyer une fois relâché
});
