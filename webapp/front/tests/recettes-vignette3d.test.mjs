import test from "node:test";
import assert from "node:assert/strict";
import { indexerSurface, cordonsVignette, creerVignettes } from "../js/pages/recettes/vignette3d.js";

// plaque 20 × 20 à z = 5, centrée sur l'origine du STL, et un dessous à z = 0
const maillage = {
  sommets: [[-10, -10, 0], [10, -10, 0], [10, 10, 0], [-10, 10, 0], [-10, -10, 5], [10, -10, 5], [10, 10, 5], [-10, 10, 5]],
  triangles: [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7]],
};
const pose = { u: 100, v: 100, angle_deg: 0 };

test("hauteurSurface : le dessus le plus haut sous le point, null hors de la pièce", () => {
  const hauteur = indexerSurface(maillage);
  assert.equal(hauteur(3, 4), 5);
  assert.equal(hauteur(10, 10), 5);
  assert.equal(hauteur(30, 0), null);
});

test("indexerSurface : un gros maillage reste rapide", () => {
  const sommets = [], triangles = [], n = 320;                       // environ 200 000 triangles sur 100 × 100 mm
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) sommets.push([(i * 100) / n, (j * 100) / n, 3]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i;
    triangles.push([a, a + 1, a + n + 2], [a, a + n + 2, a + n + 1]);
  }
  const debut = performance.now(), hauteur = indexerSurface({ sommets, triangles });
  for (let k = 0; k < 4000; k++) assert.ok(Math.abs(hauteur((k * 7.31) % 99, (k * 3.17) % 99) - 3) < 1e-9);
  assert.ok(performance.now() - debut < 1500);
});

test("cordonsVignette : le cordon suit le dessus de la pièce, et le plateau en dehors", () => {
  const [c] = cordonsVignette([{ id: "e1", type: "cordon", forme: "ligne", chemin: [[100, 100], [130, 100]] }], pose, maillage);
  assert.equal(c.type, "dose");
  assert.ok(c.points.length > 10, "une ligne de 2 points est découpée pour suivre la surface");
  assert.deepEqual(c.points[0], [0, 0, 5]);
  assert.deepEqual(c.points.at(-1), [30, 0, 0]);
  assert.equal(c.couleurs.length, c.points.length);
});

test("cordonsVignette : un point de dosage et les passes d'une forme remplie sont montrés", () => {
  const carre = { id: "e2", type: "cordon", forme: "libre", chemin: [[92, 92], [108, 92], [108, 108], [92, 108], [92, 92]],
    remplissage: { motif: "zigzag", ecart_mm: 3, angle_deg: 0, contour: true } };
  const liste = cordonsVignette([{ id: "e1", type: "point", x: 100, y: 100 }, carre], pose, maillage);
  assert.equal(liste[0].type, "dwell");
  assert.ok(liste.length >= 3, "point, contour et au moins une passe");
});

const recette = { id: "a", modifie: "2026-12-09T10:00:00", piece: { id: "p", pose }, elements: [] };

test("creerVignettes : une photo par version de recette, gardée en mémoire", async () => {
  let n = 0;
  const image = creerVignettes(async () => `photo ${++n}`);
  assert.deepEqual(await Promise.all([image(recette), image(recette)]), ["photo 1", "photo 1"]);
  assert.equal(await image(recette), "photo 1");
  assert.equal(await image({ ...recette, modifie: "2026-12-09T11:00:00" }), "photo 2");
});

test("creerVignettes : les photos se prennent une à la fois ; un échec rend null et sera retenté", async () => {
  let enCours = 0, maxi = 0, echec = true;
  const image = creerVignettes(async (r) => {
    maxi = Math.max(maxi, ++enCours);
    await new Promise((ok) => setTimeout(ok, 5));
    enCours--;
    if (r.id === "b" && echec) throw new Error("409");
    return r.id;
  });
  assert.deepEqual(await Promise.all([image(recette), image({ ...recette, id: "b" }), image({ ...recette, id: "c" })]), ["a", null, "c"]);
  assert.equal(maxi, 1);
  echec = false;
  assert.equal(await image({ ...recette, id: "b" }), "b");
});

test("creerVignettes : une photo plus voulue (page quittée) n'est pas prise, et sera prise au retour", async () => {
  const prises = [];
  const image = creerVignettes(async (r) => { prises.push(r.id); return r.id; });
  let ici = true;
  const a = image(recette, () => ici), b = image({ ...recette, id: "b" }, () => ici);
  ici = false;
  assert.deepEqual(await Promise.all([a, b]), [null, null]);
  assert.deepEqual(prises, []);
  assert.equal(await image(recette, () => true), "a");
});

test("creerVignettes : revenu sur la page pendant l'attente, la photo est prise", async () => {
  const image = creerVignettes(async (r) => r.id);
  const avant = image(recette, () => false), retour = image(recette, () => true);
  assert.deepEqual(await Promise.all([avant, retour]), ["a", "a"]);
});
