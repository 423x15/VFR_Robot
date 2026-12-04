import test from "node:test";
import assert from "node:assert/strict";
import { profilAiguille, validerAiguille, contourProfil, dureeTotale, positionA, instantDuRefus, libelleInstant } from "../js/pages/atelier/aiguille3d.js";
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

// ---------------------------------------------------------------- animation
const TRAJET = [
  { type: "descend", element: 1, points: [[0, 0, 10], [0, 0, 0]], raisons: [null, null], duree_s: 1 },
  { type: "dose", element: 1, points: [[0, 0, 0], [10, 0, 0], [40, 0, 0]], raisons: [null, null, "body"], duree_s: 4 },
  { type: "travel", element: 2, points: [[40, 0, 0], [40, 0, 0]], raisons: [null, null], duree_s: 0 },
  { type: "dwell", element: 2, points: [[40, 0, 0], [40, 0, 0]], raisons: [null, null], duree_s: 2 },
];

test("durée totale", () => { assert.equal(dureeTotale(TRAJET), 7); assert.equal(dureeTotale([]), 0); });

test("position : début, milieu d'un tronçon selon la longueur, fin, au-delà", () => {
  assert.deepEqual(positionA(TRAJET, 0), { u: 0, v: 0, h: 10, type: "descend", element: 1, raison: null });
  assert.equal(positionA(TRAJET, 0.5).h, 5);
  const p = positionA(TRAJET, 3);                       // moitié des 40 mm parcourus
  assert.equal(p.u, 20); assert.equal(p.type, "dose");
  assert.equal(positionA(TRAJET, 4.9).raison, "body"); assert.equal(positionA(TRAJET, 1.1).raison, null);
  assert.equal(positionA(TRAJET, 7).type, "dwell"); assert.deepEqual(positionA(TRAJET, 99), positionA(TRAJET, 7));
  assert.equal(positionA(TRAJET, -1).h, 10);
});

test("trajet vide : pas de position", () => assert.equal(positionA([], 0), null));

test("tronçon de durée nulle sans division par zéro", () => {
  const p = positionA(TRAJET, 5);
  assert.ok(Number.isFinite(p.u) && Number.isFinite(p.h));
  assert.equal(positionA([TRAJET[2]], 0).u, 40);
});

test("l'instant d'un refus mène à un point qui porte la même raison", () => {
  const t = instantDuRefus(TRAJET, { element: 1, raison: "body" });
  assert.equal(positionA(TRAJET, t).raison, "body");
  assert.equal(instantDuRefus(TRAJET, { element: 2, raison: "body" }), null);
});

test("libellé de l'instant", () => {
  assert.equal(libelleInstant(positionA(TRAJET, 3)), "Dosing · element 1");
  assert.equal(libelleInstant(positionA(TRAJET, 0)), "Travel · element 1");
  assert.equal(libelleInstant(null), "");
});

test("un refus au tout début du dosage montre le dosage, pas la descente", () => {
  const t = [TRAJET[0], { type: "dose", element: 1, points: [[0, 0, 0], [10, 0, 0]], raisons: ["body", "body"], duree_s: 2 }];
  const p = positionA(t, instantDuRefus(t, { element: 1, raison: "body" }));
  assert.equal(p.type, "dose"); assert.equal(p.raison, "body");
});
