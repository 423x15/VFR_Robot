import test from "node:test";
import assert from "node:assert/strict";
import { creerPeinture, creerTrait, projeterSurChemin, borneesPinceau } from "../js/pages/atelier/peinture.js";
import { tensionA, normaliserProfil, libelleProfil, poigneesProfil } from "../js/pages/atelier/profils.js";

const constant = (v) => ({ type: "constant", debit_v: v });
const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);
const valeurA = (profil, f, L) => tensionA(profil, f, L);
const PINCEAU = { v: 3, tailleMm: 10, durete: 1, force: 1 };

test("creerPeinture : N+1 échantillons au débit courant, N borné 50–1000", () => {
  const p = creerPeinture(constant(5), 100, 5);
  assert.equal(p.type, "peinture");
  assert.equal(p.base_v, 5);
  assert.equal(p.echantillons.length, 101);
  assert.ok(p.echantillons.every((v) => v === 5));
  assert.equal(creerPeinture(constant(5), 10, 5).echantillons.length, 51);
  assert.equal(creerPeinture(constant(5), 5000, 5).echantillons.length, 1001);
});
test("creerPeinture : repart d'une rampe sans la déformer", () => {
  const p = creerPeinture({ type: "rampe", debut_v: 0, fin_v: 10 }, 100, 5);
  for (const f of [0, 0.25, 0.5, 0.8, 1]) proche(valeurA(p, f, 100), 10 * f, 0.05);
});
test("trait dur (dureté 1, intensité 1, taille 10) : 3 V à ±5 mm, 5 V au-delà", () => {
  const p = creerTrait(creerPeinture(constant(5), 100, 5), PINCEAU, 100).poser(0.5);
  proche(valeurA(p, 0.5, 100), 3);
  proche(valeurA(p, 0.54, 100), 3);
  proche(valeurA(p, 0.52, 100), 3);
  proche(valeurA(p, 0.6, 100), 5);
  proche(valeurA(p, 0.4, 100), 5);
});
test("trait doux (dureté 0) : centre 3 V, bord 5 V, remontée monotone", () => {
  const p = creerTrait(creerPeinture(constant(5), 100, 5), { ...PINCEAU, durete: 0 }, 100).poser(0.5);
  proche(valeurA(p, 0.5, 100), 3);
  proche(valeurA(p, 0.55, 100), 5, 0.05);
  let precedent = -1;
  for (let i = 0; i <= 10; i++) { const v = valeurA(p, 0.5 + i * 0.005, 100); assert.ok(v >= precedent - 1e-9); precedent = v; }
});
test("intensité 0,5 : le centre n'atteint que la moitié du chemin (4 V)", () => {
  const p = creerTrait(creerPeinture(constant(5), 100, 5), { ...PINCEAU, force: 0.5 }, 100).poser(0.5);
  proche(valeurA(p, 0.5, 100), 4);
});
test("repasser 10 fois au même endroit dans un même trait ne dépasse pas l'intensité", () => {
  const trait = creerTrait(creerPeinture(constant(5), 100, 5), { ...PINCEAU, force: 0.5 }, 100);
  let p; for (let i = 0; i < 10; i++) p = trait.poser(0.5);
  proche(valeurA(p, 0.5, 100), 4);
});
test("deux traits successifs s'additionnent (le second part du résultat du premier)", () => {
  const p1 = creerTrait(creerPeinture(constant(5), 100, 5), { ...PINCEAU, force: 0.5 }, 100).poser(0.5);
  const p2 = creerTrait(p1, { ...PINCEAU, force: 0.5 }, 100).poser(0.5);
  proche(valeurA(p2, 0.5, 100), 3.5);
});
test("gomme : repeindre avec le débit de base rétablit 5 V", () => {
  const p1 = creerTrait(creerPeinture(constant(5), 100, 5), PINCEAU, 100).poser(0.5);
  const p2 = creerTrait(p1, { ...PINCEAU, v: 5 }, 100).poser(0.5);
  proche(valeurA(p2, 0.5, 100), 5);
});
test("un trait ne modifie pas le profil d'origine (immuable)", () => {
  const p0 = creerPeinture(constant(5), 100, 5);
  const copie = JSON.stringify(p0);
  creerTrait(p0, PINCEAU, 100).poser(0.5);
  assert.equal(JSON.stringify(p0), copie);
});
test("projeterSurChemin : fraction et distance sur un L", () => {
  const chemin = [[0, 0], [100, 0], [100, 100]];
  const a = projeterSurChemin(chemin, 50, 7);
  proche(a.f, 0.25); proche(a.distanceMm, 7);
  const b = projeterSurChemin(chemin, 107, 50);
  proche(b.f, 0.75); proche(b.distanceMm, 7);
  assert.ok(projeterSurChemin(chemin, 500, 500).distanceMm > 300);
  assert.deepEqual(projeterSurChemin([[5, 5]], 9, 9), { f: 0, distanceMm: Math.hypot(4, 4) });
});
test("borneesPinceau : tout est borné", () => {
  assert.deepEqual(borneesPinceau({ v: 99, tailleMm: 1, durete: 5, force: 0, gomme: 1 }), { v: 10, tailleMm: 2, durete: 1, force: 0.05, gomme: true });
  assert.deepEqual(borneesPinceau({ v: -3, tailleMm: 500, durete: -1, force: 2, gomme: false }), { v: 0, tailleMm: 100, durete: 0, force: 1, gomme: false });
});
test("profil peinture : interpolation, bornes, libellé, pas de nœuds", () => {
  const p = { type: "peinture", base_v: 5, echantillons: [0, 10, 0] };
  proche(tensionA(p, 0.25, 100), 5);
  proche(tensionA(p, -1, 100), 0); proche(tensionA(p, 2, 100), 0);
  const n = normaliserProfil({ type: "peinture", base_v: 12, echantillons: [-1, 5, 12] });
  assert.deepEqual(n, { type: "peinture", base_v: 10, echantillons: [0, 5, 10] });
  assert.equal(normaliserProfil({ type: "peinture", base_v: 5, echantillons: [5] }).type, "constant");
  assert.equal(libelleProfil(p), "painted");
  assert.deepEqual(poigneesProfil(p), []);
});

import { profilPersoDepuis } from "../js/pages/atelier/profils.js";
test("passer de « peinture » à « perso » échantillonne 25 nœuds sans NaN", () => {
  const p = creerTrait(creerPeinture(constant(5), 100, 5), PINCEAU, 100).poser(0.5);
  const perso = profilPersoDepuis(p, 100, 5);
  assert.equal(perso.type, "perso");
  assert.equal(perso.noeuds.length, 25);
  assert.ok(perso.noeuds.every(([f, v]) => Number.isFinite(f) && Number.isFinite(v)));
  proche(perso.noeuds[12][1], 3, 0.01);
});
