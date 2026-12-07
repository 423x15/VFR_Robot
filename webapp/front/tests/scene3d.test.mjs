import test from "node:test";
import assert from "node:assert/strict";
import { valeurA, cordonsDuTrajet, revelation, grillePlateau, texteEcart } from "../js/pages/atelier/scene3d.js";

test("valeurA : interpolation le long du chemin", () => {
  assert.equal(valeurA([2, 6], [[0, 0], [100, 0]], 0.5), 4);
  assert.equal(valeurA([2, 6, 6], [[0, 0], [50, 0], [100, 0]], 0.25), 4);
  assert.equal(valeurA([3], [[0, 0]], 0.7), 3);
});

test("cordonsDuTrajet : le cordon est posé sur la surface (pointe - écart), couleur par débit", () => {
  const trajet = [
    { type: "descend", element: 1, points: [[0, 0, 25], [0, 0, 9]], duree_s: 1, raisons: [] },
    { type: "dose", element: 1, points: [[0, 0, 9], [100, 0, 9]], duree_s: 5, raisons: [] },
    { type: "dwell", element: 2, points: [[50, 50, 6], [50, 50, 6]], duree_s: 1, raisons: [] },
  ];
  const elements = [{ type: "cordon", points: [[0, 0], [100, 0]], tensions: [0, 10], hauteur_mm: 5 }, { type: "point", debit_v: 3, hauteur_mm: 2 }];
  const [c, p] = cordonsDuTrajet(trajet, elements);
  assert.equal(c.troncon, 1); assert.deepEqual(c.points, [[0, 0, 4], [100, 0, 4]]);
  assert.notEqual(c.couleurs[0], c.couleurs[1]);
  assert.equal(p.type, "dwell"); assert.deepEqual(p.points, [[50, 50, 4]]);
});

test("cordonsDuTrajet : écart par point", () => {
  const trajet = [{ type: "dose", element: 1, points: [[0, 0, 10], [100, 0, 12]], duree_s: 5, raisons: [] }];
  const [c] = cordonsDuTrajet(trajet, [{ points: [[0, 0], [100, 0]], tensions: [3, 3], hauteur_mm: 5, hauteurs_mm: [5, 7] }]);
  assert.deepEqual(c.points.map((p) => p[2]), [5, 5]);
});

test("revelation : tout avant la lecture, puis au fil du temps", () => {
  const trajet = [{ duree_s: 2 }, { duree_s: 4 }, { duree_s: 0 }];
  assert.deepEqual(revelation(trajet, 0), [1, 1, 1]);
  assert.deepEqual(revelation(trajet, 1), [0.5, 0, 0]);
  assert.deepEqual(revelation(trajet, 4), [1, 0.5, 0]);
  assert.deepEqual(revelation(trajet, 6), [1, 1, 1]);
});

test("grillePlateau : lignes tous les 10 mm, majeures tous les 50", () => {
  const g = grillePlateau(100, 50);
  assert.equal(g.length, 11 + 6);
  assert.equal(g.filter((l) => l[2]).length, 3 + 2);
});

test("texteEcart", () => {
  assert.equal(texteEcart({ hauteur_mm: 5, hauteur_deplacement_mm: 20, epaisseur_mm: 0 }, null),
    "Tip 5.0 mm above the table while dispensing · travel 20.0 mm above the highest point.");
  assert.match(texteEcart({ hauteur_mm: 2, hauteur_deplacement_mm: 20, epaisseur_mm: 12 }, null), /the 12.0 mm part/);
  assert.match(texteEcart({ hauteur_mm: 2, hauteur_deplacement_mm: 20 }, { id: "x" }), /above the part/);
});
