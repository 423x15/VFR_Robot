import test from "node:test";
import assert from "node:assert/strict";
import { formaterPosition } from "../js/topbar.js";

test("position formatée avec virgule décimale et une décimale", () =>
  assert.equal(formaterPosition({ x_mm: 124.5, y_mm: 88, z_mm: 56.6 }), "X 124,5  Y 88,0  Z 56,6"));
test("position inconnue", () => assert.equal(formaterPosition(null), "X —  Y —  Z —"));
test("arrondi à une décimale", () =>
  assert.equal(formaterPosition({ x_mm: 0.04, y_mm: -3.26, z_mm: 100 }), "X 0,0  Y -3,3  Z 100,0"));
