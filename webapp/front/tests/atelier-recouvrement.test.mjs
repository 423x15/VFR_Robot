import test from "node:test";
import assert from "node:assert/strict";
import { recouvrementEffectif, positionJonction, trajetRecouvrement, pointSurBoucle, zoneRecouvrement, poidsRampe } from "../js/pages/atelier/recouvrement.js";
import { cheminCercle } from "../js/pages/atelier/formes.js";
import { longueurChemin } from "../js/pages/atelier/modele.js";

const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const cercle = (r, plus = {}) => ({ type: "cordon", forme: "cercle", params: { centre: [100, 100], rayon: r }, chemin: cheminCercle([100, 100], r), ...plus });
// rectangle 100 × 40, départ au coin ; le plus long côté va de (0,0) à (100,0)
const rectangle = (plus = {}) => ({ type: "cordon", forme: "libre", params: {}, chemin: [[0, 0], [100, 0], [100, 40], [0, 40], [0, 0]], ...plus });

test("réglage automatique : 30 mm, au plus le quart du tour ; 0 désactive ; jamais plus qu'un tour", () => {
  proche(recouvrementEffectif(cercle(50)), 30);
  const petit = cercle(5), tour = longueurChemin(petit.chemin);
  proche(recouvrementEffectif(petit), tour / 4);
  assert.equal(recouvrementEffectif(cercle(50, { recouvrement_mm: 0 })), 0);
  proche(recouvrementEffectif(cercle(50, { recouvrement_mm: 12 })), 12);
  proche(recouvrementEffectif(cercle(5, { recouvrement_mm: 500 })), tour);
});

test("forme ouverte ou point : pas de recouvrement, même avec une valeur restée sur l'élément", () => {
  const ouvert = { type: "cordon", forme: "libre", params: {}, chemin: [[0, 0], [50, 0], [50, 50]], recouvrement_mm: 20 };
  assert.equal(recouvrementEffectif(ouvert), 0);
  assert.equal(trajetRecouvrement(ouvert), null);
  assert.equal(recouvrementEffectif({ type: "point", x: 1, y: 1 }), 0);
  assert.equal(trajetRecouvrement(cercle(50, { recouvrement_mm: 0 })), null);
});

test("jonction : milieu du plus long côté droit ; point de départ sur un cercle", () => {
  proche(positionJonction(rectangle().chemin), 50);
  // le plus long côté n'est pas le premier
  proche(positionJonction([[0, 0], [20, 0], [20, 90], [0, 90], [0, 0]]), 20 + 45);
  assert.equal(positionJonction(cercle(50).chemin), 0);
});

test("jonction : un côté droit à cheval sur le point de départ est vu en entier", () => {
  // départ au milieu du grand côté (trapèze : un seul côté de 100 mm)
  const chemin = [[50, 0], [100, 0], [80, 40], [20, 40], [0, 0], [50, 0]], tour = longueurChemin(chemin);
  const s = positionJonction(chemin);
  proche(Math.min(s, tour - s), 0);
});

test("trajet : tour + L, centré sur la jonction, points tous les 1 mm au plus, sans doublon", () => {
  const t = trajetRecouvrement(rectangle({ recouvrement_mm: 20 }));
  proche(t.tourMm, 280); proche(t.longueurMm, 20); proche(t.jonctionMm, 50);
  proche(longueurChemin(t.points), 300, 1e-6);
  assert.deepEqual(t.points[0].map(Math.round), [40, 0]);
  assert.deepEqual(t.points[t.points.length - 1].map(Math.round), [60, 0]);
  for (let i = 1; i < t.points.length; i++) {
    const d = Math.hypot(t.points[i][0] - t.points[i - 1][0], t.points[i][1] - t.points[i - 1][1]);
    assert.ok(d > 1e-6 && d <= 1 + 1e-9, `pas ${d}`);
  }
  assert.ok(t.points.some(([u, v]) => Math.hypot(u - 100, v - 40) < 1e-9), "les coins sont conservés");
});

test("rampes : 0 au départ et à l'arrivée, 1 entre les deux, somme = 1 au même endroit de la pièce", () => {
  const t = trajetRecouvrement(rectangle({ recouvrement_mm: 20 }));
  proche(t.poids[0], 0); proche(t.poids[t.poids.length - 1], 0);
  assert.ok(t.poids.every((w) => w >= 0 && w <= 1));
  let cumul = 0;
  const d = t.points.map((p, i) => { if (i) cumul += Math.hypot(p[0] - t.points[i - 1][0], p[1] - t.points[i - 1][1]); return cumul; });
  const poidsA = (x) => { const i = d.findIndex((v) => v >= x - 1e-9); if (i <= 0) return t.poids[0];
    return t.poids[i - 1] + (t.poids[i] - t.poids[i - 1]) * (x - d[i - 1]) / (d[i] - d[i - 1]); };
  for (let x = 0; x <= 20; x += 2.5) proche(poidsA(x) + poidsA(x + 280), 1, 1e-6);
  proche(poidsA(150), 1);
});

test("recouvrement d'un tour complet : deux tours", () => {
  const e = cercle(20, { recouvrement_mm: 9999 }), tour = longueurChemin(e.chemin);
  const t = trajetRecouvrement(e);
  proche(t.longueurMm, tour);
  proche(longueurChemin(t.points), 2 * tour, 0.05);
});

test("abscisses : position sur le tracé d'origine (le débit peint reste au même endroit)", () => {
  const t = trajetRecouvrement(rectangle({ recouvrement_mm: 20 }));
  assert.equal(t.abscisses.length, t.points.length);
  proche(t.abscisses[0], 40 / 280);
  assert.ok(t.abscisses.every((f) => f >= 0 && f <= 1));
});

test("courbe fermée sans point de fermeture dupliqué : le dernier segment est quand même parcouru", () => {
  const e = { type: "cordon", forme: "courbe", params: { ferme: true }, chemin: [[0, 0], [60, 0], [60, 30], [0, 30]], recouvrement_mm: 10 };
  const t = trajetRecouvrement(e);
  proche(t.tourMm, 180);
  proche(longueurChemin(t.points), 190, 1e-6);
});

test("très petite forme (lettre « o ») : trajet valide", () => {
  const t = trajetRecouvrement(cercle(2));
  assert.ok(t.points.length >= 4);
  assert.ok(t.points.every((p) => p.every(Number.isFinite)) && t.poids.every(Number.isFinite));
});

test("zone à surligner : les L mm centrés sur la jonction, et un point de la boucle", () => {
  const z = zoneRecouvrement(rectangle({ recouvrement_mm: 20 }));
  proche(longueurChemin(z), 20, 1e-6);
  assert.deepEqual(z[0].map(Math.round), [40, 0]);
  assert.deepEqual(z[z.length - 1].map(Math.round), [60, 0]);
  assert.equal(zoneRecouvrement(rectangle({ recouvrement_mm: 0 })), null);
  assert.deepEqual(pointSurBoucle(rectangle().chemin, 290).map(Math.round), [10, 0]);
});

// ---- Réglage du Banc (courbure et longueur)
test("courbure : 0 = rampe droite ; positive = au-dessus (plus de matière), négative = en dessous", () => {
  proche(poidsRampe(0.5, 0), 0.5);
  assert.ok(poidsRampe(0.5, 2) > 0.5 && poidsRampe(0.5, -2) < 0.5);
  for (const k of [-4, 0, 4]) { proche(poidsRampe(0, k), 0); proche(poidsRampe(1, k), 1); }
  proche(poidsRampe(0.5, undefined), 0.5);
});

test("réglage du Banc : longueur automatique et forme de la rampe viennent de la recette", () => {
  proche(recouvrementEffectif(cercle(50), { jonction_mm: 50 }), 50);
  proche(recouvrementEffectif(cercle(50, { recouvrement_mm: 12 }), { jonction_mm: 50 }), 12);   // la forme garde le sien
  const droit = trajetRecouvrement(rectangle(), { jonction_mm: 20 });
  const bombe = trajetRecouvrement(rectangle(), { jonction_mm: 20, jonction_courbure: 3 });
  proche(bombe.longueurMm, 20);
  const i = droit.poids.findIndex((w) => w >= 0.5);
  assert.ok(bombe.poids[i] > droit.poids[i] + 0.1);
  // la descente est le miroir de la montée
  const n = bombe.poids.length;
  proche(bombe.poids[i], bombe.poids[n - 1 - i], 0.02);
  proche(longueurChemin(zoneRecouvrement(rectangle(), { jonction_mm: 20 })), 20);
});
