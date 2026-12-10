import test from "node:test";
import assert from "node:assert/strict";
import { PAGES, routeDepuisHash, hashPour } from "../js/router.js";

test("les quatre pages", () => assert.deepEqual(PAGES, ["atelier", "manuel", "recettes", "banc"]));
test("chaque page est reconnue", () => {
  for (const p of PAGES) assert.deepEqual(routeDepuisHash("#/" + p), { page: p, sous: null });
});
test("sous-page reconnue", () => assert.deepEqual(routeDepuisHash("#/banc/hauteurs"), { page: "banc", sous: "hauteurs" }));
test("hash vide : atelier", () => assert.deepEqual(routeDepuisHash(""), { page: "atelier", sous: null }));
test("hash inconnu : atelier", () => assert.deepEqual(routeDepuisHash("#/n'importe-quoi"), { page: "atelier", sous: null }));
test("sous-page inconnue : page seule", () => assert.deepEqual(routeDepuisHash("#/banc/inconnue"), { page: "banc", sous: null }));
test("aller-retour", () => assert.deepEqual(routeDepuisHash(hashPour("banc", "hauteurs")), { page: "banc", sous: "hauteurs" }));

test("garde de navigation (mode démo) : seule l'Atelier est permise", async () => {
  const { navigationBloquee } = await import("../js/router.js");
  assert.equal(navigationBloquee({ page: "banc", sous: null }, true), true);
  assert.equal(navigationBloquee({ page: "manuel", sous: null }, true), true);
  assert.equal(navigationBloquee({ page: "atelier", sous: null }, true), false);
  assert.equal(navigationBloquee({ page: "banc", sous: null }, false), false);
});

import { SOUS_PAGES } from "../js/router.js";
test("ancien signet #/banc/zone : retombe sur la page par défaut du Banc", () =>
  assert.deepEqual(routeDepuisHash("#/banc/zone"), { page: "banc", sous: null }));
test("sous-pages du Banc sans « zone »", () =>
  assert.deepEqual(SOUS_PAGES.banc, ["miseenroute", "calibration", "hauteurs", "aiguille", "jonction", "reseau", "acces"]));
