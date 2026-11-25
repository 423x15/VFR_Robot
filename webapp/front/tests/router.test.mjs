import test from "node:test";
import assert from "node:assert/strict";
import { PAGES, routeDepuisHash, hashPour } from "../js/router.js";

test("les quatre pages", () => assert.deepEqual(PAGES, ["atelier", "manuel", "recettes", "banc"]));
test("chaque page est reconnue", () => {
  for (const p of PAGES) assert.deepEqual(routeDepuisHash("#/" + p), { page: p, sous: null });
});
test("sous-page reconnue", () => assert.deepEqual(routeDepuisHash("#/banc/zone"), { page: "banc", sous: "zone" }));
test("hash vide : atelier", () => assert.deepEqual(routeDepuisHash(""), { page: "atelier", sous: null }));
test("hash inconnu : atelier", () => assert.deepEqual(routeDepuisHash("#/n'importe-quoi"), { page: "atelier", sous: null }));
test("sous-page inconnue : page seule", () => assert.deepEqual(routeDepuisHash("#/banc/inconnue"), { page: "banc", sous: null }));
test("aller-retour", () => assert.deepEqual(routeDepuisHash(hashPour("banc", "zone")), { page: "banc", sous: "zone" }));
