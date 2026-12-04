import test from "node:test";
import assert from "node:assert/strict";
import { profilAiguille, validerAiguille, contourProfil } from "../js/pages/atelier/aiguille3d.js";
import { routeDepuisHash } from "../js/router.js";

const DEFAUT = { diametre_mm: 1, longueur_mm: 10, cone_bas_mm: 10, cone_haut_mm: 10, cone_longueur_mm: 0, corps_mm: 10 };

test("profil du défaut : pointe, aiguille, corps", () =>
  assert.deepEqual(profilAiguille(DEFAUT), [[0, 0], [0.5, 0], [0.5, 10], [5, 10], [5, 50]]));

test("profil avec un cône", () =>
  assert.deepEqual(profilAiguille({ ...DEFAUT, cone_bas_mm: 4, cone_haut_mm: 8, cone_longueur_mm: 6, corps_mm: 30 }, 20),
    [[0, 0], [0.5, 0], [0.5, 10], [2, 10], [4, 16], [15, 16], [15, 36]]));

test("contour symétrique pour le dessin à plat", () => {
  const c = contourProfil([[0, 0], [1, 0], [1, 5]]);
  assert.deepEqual(c, [[0, 0], [1, 0], [1, 5], [-1, 5], [-1, 0]]);
});

test("cotes valides", () => assert.equal(validerAiguille(DEFAUT), null));

for (const [cle, v, mot] of [["diametre_mm", 0, "Needle diameter"], ["corps_mm", 151, "Dispenser body diameter"],
  ["longueur_mm", NaN, "Needle length"], ["cone_haut_mm", 5, "Cone top diameter"]])
  test(`cote refusée : ${cle}`, () => assert.match(validerAiguille({ ...DEFAUT, [cle]: v }), new RegExp(mot)));

test("sous-page Needle", () => assert.deepEqual(routeDepuisHash("#/banc/aiguille"), { page: "banc", sous: "aiguille" }));
