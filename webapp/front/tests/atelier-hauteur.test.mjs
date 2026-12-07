import test from "node:test";
import assert from "node:assert/strict";
import { reperesZ, zA, hauteursParPoint } from "../js/pages/atelier/hauteur.js";
import { creerElementCourbe, creerElementCordon, recetteInitiale } from "../js/pages/atelier/modele.js";

const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);
const recette = { ...recetteInitiale(null), hauteur_mm: 50, hauteur_deplacement_mm: 10 };
const cle = (u, v, z = undefined) => ({ u, v, type: "lisse", rayon_mm: 0, ...(z === undefined ? {} : { h_mm: z }) });

test("zA : aucun repère → défaut ; un seul → constant", () => {
  assert.equal(zA([], 0.4, 50), 50);
  assert.equal(zA([[0.3, 22]], 0, 50), 22);
  assert.equal(zA([[0.3, 22]], 1, 50), 22);
});
test("zA : interpolation linéaire, constant avant et après", () => {
  const r = [[0.2, 10], [0.8, 20]];
  proche(zA(r, 0.5, 0), 15); proche(zA(r, 0, 0), 10); proche(zA(r, 1, 0), 20);
  proche(zA(r, 0.35, 0), 12.5);
});
test("reperesZ : repères hors ordre triés, doublons fusionnés, pas de NaN", () => {
  const e = creerElementCordon({ id: "e1", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {} });
  e.profil_h = { reperes: [[0.8, 20], [0.2, 10], [0.2, 12], [0.5, 15]] };
  const r = reperesZ(e);
  assert.deepEqual(r.map((x) => x[0]), [0.2, 0.5, 0.8]);
  assert.equal(r[0][1], 12);
  assert.ok(r.every(([f, z]) => Number.isFinite(f) && Number.isFinite(z)));
  assert.deepEqual(reperesZ(creerElementCordon({ id: "e2", forme: "ligne", chemin: [[0, 0], [1, 0]], params: {} })), []);
});
test("reperesZ d'une courbe : les points clés qui ont un Z, à leur fraction du chemin", () => {
  const e = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0, 10), cle(50, 0), cle(100, 0, 30)], ferme: false });
  const r = reperesZ(e);
  assert.equal(r.length, 2);
  proche(r[0][0], 0, 1e-3); proche(r[1][0], 1, 1e-3);
  assert.deepEqual(r.map((x) => x[1]), [10, 30]);
});
test("hauteursParPoint : null sans repère, un Z par point avec", () => {
  const sans = creerElementCordon({ id: "e1", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {} });
  assert.equal(hauteursParPoint(sans, recette), null);
  const e = creerElementCourbe({ id: "e2", pointsCles: [cle(0, 0, 10), cle(50, 0), cle(100, 0, 30)], ferme: false });
  const z = hauteursParPoint(e, recette);
  assert.equal(z.length, e.chemin.length);
  proche(z[0], 10, 1e-6); proche(z[z.length - 1], 30, 1e-6);
  proche(z[Math.floor(z.length / 2)], 20, 0.5);
  assert.deepEqual([...z], [...z].sort((a, b) => a - b));
});
test("hauteursParPoint : un seul repère = Z constant sur tout le cordon", () => {
  const e = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0), cle(50, 0, 22), cle(100, 0)], ferme: false });
  assert.ok(hauteursParPoint(e, recette).every((z) => z === 22));
});
test("hauteursParPoint : un point n'a pas de Z variable", () => {
  assert.equal(hauteursParPoint({ type: "point", x: 1, y: 1 }, recette), null);
});

import { alerteHauteur, courbeZ } from "../js/pages/atelier/hauteur.js";

test("alerteHauteur : message anglais si un repère n'est pas sous la hauteur de déplacement", () => {
  assert.equal(alerteHauteur([[0, 2], [1, 8]], 10), null);
  assert.equal(alerteHauteur([], 10), null);
  assert.match(alerteHauteur([[0, 2], [1, 12]], 10), /^Height 12 mm is not below the travel height \(10 mm\)/);
  assert.match(alerteHauteur([[0.5, 10]], 10), /not below/);
});
test("courbeZ : n+1 échantillons [fraction, Z], Z de la recette sans repère", () => {
  const e = creerElementCordon({ id: "e1", forme: "ligne", chemin: [[0, 0], [100, 0]], params: {} });
  const c = courbeZ(e, recette, 10);
  assert.equal(c.length, 11);
  assert.ok(c.every(([, z]) => z === 50));
  e.profil_h = { reperes: [[0, 10], [1, 30]] };
  const d = courbeZ(e, recette, 10);
  proche(d[5][1], 20); proche(d[0][1], 10); proche(d[10][1], 30);
});
test("forme fermée : le Z revient en douceur vers le premier repère sur le dernier segment (pas de saut à la fermeture)", () => {
  const ferme = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0, 20), cle(40, 0, 22), cle(40, 20, 24), cle(0, 20, 26)], ferme: true });
  const r = reperesZ(ferme);
  proche(zA(r, 1, 0), 20, 1e-6);                      // retour au Z du départ
  const fDernier = r.find(([, z]) => z === 26)[0];
  proche(zA(r, (fDernier + 1) / 2, 0), 23, 0.01);     // à mi-chemin du dernier segment : entre 26 et 20
  const ouvert = creerElementCourbe({ id: "e2", pointsCles: [cle(0, 0, 20), cle(40, 0, 26)], ferme: false });
  proche(zA(reperesZ(ouvert), 1, 0), 26);             // courbe ouverte : inchangé
});
