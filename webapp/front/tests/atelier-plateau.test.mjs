import test from "node:test";
import assert from "node:assert/strict";
import {
  plateauDepuisConfig, positionVersPlateau, graduations,
  vueInitiale, boiteVue, zoomerAutour, deplacerVue,
} from "../js/pages/atelier/plateau.js";

const plateau = { largeur: 320, profondeur: 300, calibre: true };
const proche = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("plateauDepuisConfig : défaut, course sans calibration, calibration", () => {
  assert.deepEqual(plateauDepuisConfig(null), { largeur: 320, profondeur: 300, calibre: false });
  assert.deepEqual(plateauDepuisConfig({ limites_robot: { x: [0, 250], y: [0, 400] } }), { largeur: 400, profondeur: 250, calibre: false });
  assert.deepEqual(plateauDepuisConfig({ calibration: { largeur_mm: 320, profondeur_mm: 300 } }), { largeur: 320, profondeur: 300, calibre: true });
  assert.deepEqual(plateauDepuisConfig({ limites_robot: "n'importe quoi" }), { largeur: 320, profondeur: 300, calibre: false });
});

test("positionVersPlateau : mêmes valeurs que robot_vers_canvas", () => {
  const calib = { origine: [10, 20], eu: [0, 1], ev: [1, 0] };
  assert.deepEqual(positionVersPlateau(calib, { x_mm: 60, y_mm: 120 }), [100, 50]);
});

test("positionVersPlateau : sans calibration (Y, X) ; position périmée ou illisible : null", () => {
  assert.deepEqual(positionVersPlateau(null, { x_mm: 60, y_mm: 120 }), [120, 60]);
  assert.equal(positionVersPlateau(null, null), null);
  assert.equal(positionVersPlateau(null, { x_mm: 1, y_mm: 2, perime: true }), null);
  assert.equal(positionVersPlateau(null, { x_mm: "a", y_mm: 2 }), null);
});

test("graduations : multiples de 50 mm strictement dans le plateau", () => {
  const g = graduations(320, 300);
  assert.deepEqual(g.u, [50, 100, 150, 200, 250, 300]);
  assert.deepEqual(g.v, [50, 100, 150, 200, 250]);
});

test("boiteVue : plateau entier à zoom 1, moitié à zoom 2", () => {
  assert.deepEqual(boiteVue(plateau, vueInitiale()), { x: 0, y: 0, w: 320, h: 300 });
  const b = boiteVue(plateau, { zoom: 2, cu: null, cv: null });
  assert.equal(b.w, 160); assert.equal(b.h, 150);
  assert.deepEqual([b.x, b.y], [80, 75]);
});

test("zoomerAutour : borné à 1–8, le point visé reste fixe à l'écran", () => {
  assert.equal(zoomerAutour(plateau, vueInitiale(), 100, [160, 150]).zoom, 8);
  assert.equal(zoomerAutour(plateau, vueInitiale(), 0.001, [160, 150]).zoom, 1);
  const v = zoomerAutour(plateau, vueInitiale(), 2, [100, 100]);
  const avant = boiteVue(plateau, vueInitiale()), apres = boiteVue(plateau, v);
  proche((100 - avant.x) / avant.w, (100 - apres.x) / apres.w);
  proche((100 - avant.y) / avant.h, (100 - apres.y) / apres.h);
});

test("deplacerVue : la boîte reste dans le plateau", () => {
  const v = deplacerVue(plateau, { zoom: 2, cu: null, cv: null }, 1e6, -1e6);
  const b = boiteVue(plateau, v);
  assert.ok(b.x + b.w <= 320 + 1e-9 && b.y >= -1e-9);
  assert.deepEqual(boiteVue(plateau, deplacerVue(plateau, vueInitiale(), 50, 50)), { x: 0, y: 0, w: 320, h: 300 });
});
