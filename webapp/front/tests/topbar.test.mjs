import test from "node:test";
import assert from "node:assert/strict";
import { formaterPosition } from "../js/topbar.js";

test("position formatée avec virgule décimale et une décimale", () =>
  assert.equal(formaterPosition({ x_mm: 124.5, y_mm: 88, z_mm: 56.6 }), "X 124,5  Y 88,0  Z 56,6"));
test("position inconnue", () => assert.equal(formaterPosition(null), "X —  Y —  Z —"));
test("arrondi à une décimale", () =>
  assert.equal(formaterPosition({ x_mm: 0.04, y_mm: -3.26, z_mm: 100 }), "X 0,0  Y -3,3  Z 100,0"));

import { estToucheArret, messageArret } from "../js/topbar.js";

test("Échap déclenche l'arrêt, aucune autre touche", () => {
  assert.equal(estToucheArret({ code: "Escape" }), true);
  assert.equal(estToucheArret({ code: "KeyS" }), false);
  assert.equal(estToucheArret({ code: "Space" }), false);
});
test("accusé d'arrêt : succès et échec", () => {
  assert.equal(messageArret(null), "Arrêt envoyé");
  assert.match(messageArret(new Error("réseau")), /non confirmé.*réseau.*arrêt d'urgence matériel/);
});

import { raisonHomeImpossible } from "../js/topbar.js";

test("Go home : possible quand le robot est connecté et libre", () =>
  assert.equal(raisonHomeImpossible({ robot: { connecte: true }, cordon_en_cours: false, cordon_actif: false }), ""));
test("Go home : impossible sans serveur, sans robot ou pendant un tracé", () => {
  assert.match(raisonHomeImpossible(null), /injoignable/);
  assert.match(raisonHomeImpossible({ robot: { connecte: false } }), /déconnecté/);
  assert.match(raisonHomeImpossible({ robot: { connecte: true }, cordon_en_cours: true }), /tracé est en cours/);
  assert.match(raisonHomeImpossible({ robot: { connecte: true }, cordon_actif: true }), /tracé est en cours/);
});
