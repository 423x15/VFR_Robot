import test from "node:test";
import assert from "node:assert/strict";
import { aDesZAbsolus, convertirHauteurs, zPlateau } from "../js/pages/atelier/migration-hauteurs.js";

const CALIB = { largeur_mm: 300, profondeur_mm: 300, plan_z: { z0: 60, gu: 0, gv: 0 } };
const ANCIEN = {
  recette: { vitesse_mm_s: 40, z_depot_mm: 55, z_deplacement_mm: 0, debit_v: 3, duree_point_s: 0.3 },
  elements: [
    { id: "e1", type: "point", x: 10, y: 10, z_depot_mm: 58 },
    { id: "e2", type: "cordon", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {}, z_depot_mm: null, profil_z: { reperes: [[0, 56], [1, 52]] } },
    { id: "e3", type: "cordon", forme: "courbe", chemin: [[0, 0], [10, 0]], params: { points_cles: [{ u: 0, v: 0, rayon_mm: 0, z_mm: 57 }, { u: 10, v: 0, rayon_mm: 0 }] } },
  ],
};

test("aDesZAbsolus : ancienne recette oui, projet en hauteurs non", () => {
  assert.equal(aDesZAbsolus(ANCIEN), true);
  assert.equal(aDesZAbsolus({ recette: { hauteur_mm: 5 }, elements: [{ type: "point", x: 1, y: 1, hauteur_mm: 3 }] }), false);
});

test("conversion avec le zéro du plateau : hauteur = plateau - Z, anciennes clés retirées", () => {
  const r = convertirHauteurs(ANCIEN, CALIB);
  assert.equal(r.converti, true);
  assert.equal(r.recette.hauteur_mm, 5); assert.equal(r.recette.hauteur_deplacement_mm, 60); assert.equal(r.recette.epaisseur_mm, 0);
  assert.ok(!("z_depot_mm" in r.recette) && !("z_deplacement_mm" in r.recette));
  assert.equal(r.elements[0].hauteur_mm, 2);
  assert.equal(r.elements[1].hauteur_mm, null);
  assert.deepEqual(r.elements[1].profil_h, { reperes: [[0, 4], [1, 8]] });
  assert.equal(r.elements[2].params.points_cles[0].h_mm, 3);
  assert.equal(aDesZAbsolus(r), false);
  assert.equal(r.ajustes, 0);
});

test("sans zéro mesuré : rien n'est deviné, le projet reste à convertir", () => {
  const r = convertirHauteurs(ANCIEN, { largeur_mm: 300, profondeur_mm: 300 });
  assert.equal(r.converti, false); assert.equal(aDesZAbsolus(r), true);
});

test("ancienne valeur sous le plateau : ramenée à la borne et signalée", () => {
  const r = convertirHauteurs({ recette: { z_depot_mm: 61, z_deplacement_mm: 30 }, elements: [] }, CALIB);
  assert.equal(r.recette.hauteur_mm, 0.2); assert.equal(r.ajustes, 1);
});

test("avec une pièce STL : anciens Z retirés sans conversion (ils n'étaient pas utilisés)", () => {
  const r = convertirHauteurs({ ...ANCIEN, piece: { id: "x" } }, CALIB);
  assert.ok(!("hauteur_mm" in r.recette)); assert.equal(r.elements[0].hauteur_mm, null);
  assert.equal(aDesZAbsolus(r), false);
});

test("zPlateau : plan incliné", () => {
  assert.equal(zPlateau({ plan_z: { z0: 50, gu: 0.01, gv: -0.01 } }, 100, 50), 50.5);
  assert.equal(zPlateau({}, 1, 1), null);
});
