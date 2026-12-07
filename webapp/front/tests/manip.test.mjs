import test from "node:test";
import assert from "node:assert/strict";
import { cadreManip, poigneeSous, geste } from "../js/pages/atelier/manip.js";

const objet = (etat, opts = {}) => ({ etat: () => etat, echelle: true, rotation: true, ...opts });
const E = { u: 100, v: 100, demiL: 20, demiP: 10, angle: 0 };

test("cadre : coins et poignée de rotation au-dessus", () => {
  const c = cadreManip(objet(E), 1);
  assert.deepEqual(c.coins, [[80, 90], [120, 90], [120, 110], [80, 110]]);
  assert.deepEqual(c.rotation, [100, 62]);
});

test("poigneeSous : rotation, coin, intérieur, dehors", () => {
  const o = objet(E);
  assert.equal(poigneeSous(o, 100, 62, 1), "rotation");
  assert.equal(poigneeSous(o, 121, 111, 1), "coin");
  assert.equal(poigneeSous(o, 105, 102, 1), "deplacer");
  assert.equal(poigneeSous(o, 200, 200, 1), null);
  assert.equal(poigneeSous(objet(E, { echelle: false }), 121, 111, 1), "deplacer");   // marge de prise autour de l'objet
  assert.equal(poigneeSous(objet(E), 140, 100, 1), null);
});

test("geste : déplacer, agrandir en gardant les proportions, tourner", () => {
  assert.deepEqual(geste("deplacer", E, [100, 100], [110, 95]), { ...E, u: 110, v: 95 });
  const g = geste("coin", E, [120, 110], [160, 130]);                 // coin bas-droit tiré : le coin haut-gauche (80, 90) ne bouge pas
  assert.ok(Math.abs(g.demiL / g.demiP - 2) < 1e-9 && Math.abs(g.demiL - 40) < 1e-9);
  assert.ok(Math.abs(g.u - g.demiL - 80) < 1e-9 && Math.abs(g.v - g.demiP - 90) < 1e-9);
  assert.equal(geste("rotation", E, [100, 62], [150, 100]).angle, 90);
  assert.equal(geste("rotation", E, [100, 62], [100, 40]).angle, 0);
});
