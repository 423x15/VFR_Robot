import test from "node:test";
import assert from "node:assert/strict";
import { niveauxDeGris, seuilOtsu, masque, contours, simplifier, versPlateau, filtrer, aire, contoursDeLImage } from "../js/pages/atelier/image-contours.js";

// Masque l × h depuis une liste de lignes de texte ("#" = dedans).
const dessin = (lignes) => ({ l: lignes[0].length, h: lignes.length, m: Uint8Array.from(lignes.join("").split(""), (c) => (c === "#" ? 1 : 0)) });
const bornes = (c) => [Math.min(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[0])), Math.max(...c.map((p) => p[1]))];

test("niveaux de gris : la transparence compte comme du blanc", () => {
  const g = niveauxDeGris(Uint8ClampedArray.from([0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]));
  assert.deepEqual([...g], [0, 255, 255]);
});

test("seuil d'Otsu entre deux populations", () => {
  const g = Uint8Array.from([...Array(50).fill(20), ...Array(50).fill(220)]);
  const s = seuilOtsu(g);
  assert.ok(s >= 20 && s < 220, String(s));
  assert.deepEqual([...masque(Uint8Array.from([10, 200]), s, false)], [1, 0]);
  assert.deepEqual([...masque(Uint8Array.from([10, 200]), s, true)], [0, 1]);
});

test("un carré plein : un contour fermé autour", () => {
  const { l, h, m } = dessin(["......", ".###..", ".###..", ".###..", "......"]);
  const cs = contours(m, l, h);
  assert.equal(cs.length, 1);
  const [x0, y0, x1, y1] = bornes(cs[0]);
  assert.ok(x0 >= 1 && x0 <= 1.5 && y0 >= 1 && y0 <= 1.5 && x1 >= 3.5 && x1 <= 4 && y1 >= 3.5 && y1 <= 4, JSON.stringify(bornes(cs[0])));
  assert.ok(Math.abs(aire(cs[0])) > 7 && Math.abs(aire(cs[0])) <= 9);
});

test("un anneau : le bord extérieur et le trou", () => {
  const { l, h, m } = dessin([".......", ".#####.", ".#...#.", ".#...#.", ".#####.", "......."]);
  assert.equal(contours(m, l, h).length, 2);
});

test("deux taches séparées, et deux pixels en diagonale restent deux formes", () => {
  const a = dessin(["##...", "##...", ".....", "...##"]);
  assert.equal(contours(a.m, a.l, a.h).length, 2);
  const b = dessin(["#.", ".#"]);
  assert.equal(contours(b.m, b.l, b.h).length, 2);
});

test("simplifier : garde les coins, retire les points alignés", () => {
  const carre = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];
  assert.deepEqual(simplifier(carre, 0.1), [[0, 0], [2, 0], [2, 2], [0, 2]]);
});

test("versPlateau : image centrée sur (u, v), largeur en mm, proportions gardées", () => {
  const p = versPlateau([[0, 0], [200, 100]], { u: 100, v: 50, largeur_mm: 80 }, 200, 100);
  assert.deepEqual(p, [[60, 30], [140, 70]]);
});

test("filtrer : formes trop petites retirées, plafond", () => {
  const petit = [[0, 0], [1, 0], [1, 1], [0, 1]], grand = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.deepEqual(filtrer([petit, grand], 2), [grand]);
  assert.equal(filtrer(Array(100).fill(grand), 2, 60).length, 60);
});

test("contoursDeLImage : chaîne complète, contours fermés en mm sur le plateau", () => {
  const { l, h, m } = dessin(["........", ".####...", ".####...", ".####...", ".####...", "........"]);
  const rgba = new Uint8ClampedArray(l * h * 4);
  m.forEach((v, i) => rgba.set(v ? [0, 0, 0, 255] : [255, 255, 255, 255], i * 4));
  const r = contoursDeLImage({ rgba, l, h }, { u: 50, v: 50, largeur_mm: 80 }, { tailleMinMm: 2 });
  assert.equal(r.contours.length, 1);
  const c = r.contours[0];
  assert.ok(c.length >= 4 && c.length <= 12, String(c.length));
  assert.ok(c.every(([u, v]) => u > 10 && u < 70 && v > 20 && v < 80));
});

import { dedans, cordonsDesFormes, formeTouchee, tailleMinDepuisCurseur, coinsImage } from "../js/pages/atelier/image-panneau.js";

test("dedans : point dans un polygone", () => {
  const carre = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(dedans([5, 5], carre), true); assert.equal(dedans([15, 5], carre), false);
});

test("cordonsDesFormes : un cordon fermé par forme choisie ; refus hors plateau", () => {
  const a = [[10, 10], [20, 10], [20, 20]], b = [[30, 30], [40, 30], [40, 40]];
  const r = cordonsDesFormes([a, b], new Set([1]), { largeur: 100, profondeur: 100 });
  assert.equal(r.erreur, null); assert.equal(r.cordons.length, 1);
  assert.deepEqual(r.cordons[0].chemin, [[10, 10], [20, 10], [20, 20], [10, 10]]);
  assert.equal(r.cordons[0].forme, "libre");
  assert.match(cordonsDesFormes([[[90, 90], [110, 90], [100, 100]]], new Set(), { largeur: 100, profondeur: 100 }).erreur, /outside the table/);
});

test("formeTouchee : la plus petite forme sous le doigt, avec une marge pour les traits fins", () => {
  const grand = [[0, 0], [50, 0], [50, 50], [0, 50]], trou = [[20, 20], [30, 20], [30, 30], [20, 30]], fin = [[60, 10], [61, 10], [61, 20], [60, 20]];
  assert.equal(formeTouchee([grand, trou, fin], 25, 25), 1);
  assert.equal(formeTouchee([grand, trou, fin], 5, 5), 0);
  assert.equal(formeTouchee([grand, trou, fin], 62, 15), 2);
  assert.equal(formeTouchee([grand, trou, fin], 90, 90), null);
});

test("curseur moins / plus de formes : 20 mm à gauche, 0,5 mm à droite", () => {
  assert.equal(tailleMinDepuisCurseur(0), 20); assert.equal(tailleMinDepuisCurseur(100), 0.5);
  assert.ok(tailleMinDepuisCurseur(50) < 20 && tailleMinDepuisCurseur(50) > 0.5);
});
test("coinsImage : rectangle centré, proportions de l'image", () => {
  assert.deepEqual(coinsImage({ l: 200, h: 100, pose: { u: 50, v: 50, largeur_mm: 40 } }), [[30, 40], [70, 40], [70, 60], [30, 60]]);
});
