import test from "node:test";
import assert from "node:assert/strict";
import {
  PROFILS, profilParDefaut, normaliserProfil, libelleProfil, borneVitesse, borneDuree, borneZ,
} from "../js/pages/atelier/profils.js";

test("les quatre profils de la maquette", () => assert.deepEqual(PROFILS, ["constant", "rampe", "sinus", "perso"]));

test("profil par défaut de chaque type", () => {
  assert.deepEqual(profilParDefaut("constant", 3), { type: "constant", debit_v: 3 });
  assert.deepEqual(profilParDefaut("rampe", 3), { type: "rampe", debut_v: 3, fin_v: 5 });
  assert.deepEqual(profilParDefaut("rampe", 9.5), { type: "rampe", debut_v: 9.5, fin_v: 10 });
  assert.deepEqual(profilParDefaut("sinus", 3), { type: "sinus", min_v: 3, max_v: 5, periode_mm: 20 });
  assert.deepEqual(profilParDefaut("perso", 3), { type: "perso", noeuds: [[0, 3], [1, 3]] });
});

test("normaliserProfil : tensions bornées 0–10, période ≥ 1, NaN → 0", () => {
  const r = normaliserProfil({ type: "rampe", debut_v: -3, fin_v: 99 });
  assert.equal(r.debut_v, 0); assert.equal(r.fin_v, 10);
  assert.equal(normaliserProfil({ type: "constant", debit_v: "abc" }).debit_v, 0);
  assert.equal(normaliserProfil({ type: "sinus", min_v: 2, max_v: 6, periode_mm: 0 }).periode_mm, 1);
});

test("normaliserProfil perso : nœuds triés, fractions dans [0,1], deux nœuds minimum", () => {
  const r = normaliserProfil({ type: "perso", noeuds: [[0.8, 5], [-1, 20], [0.2, 1]] });
  assert.deepEqual(r.noeuds, [[0, 10], [0.2, 1], [0.8, 5]]);
  assert.equal(normaliserProfil({ type: "perso", noeuds: [[0.5, 3]] }).noeuds.length, 2);
});

test("libellés", () => {
  assert.equal(libelleProfil({ type: "rampe", debut_v: 2, fin_v: 6 }), "rampe 2→6 V");
  assert.equal(libelleProfil({ type: "constant", debit_v: 3 }), "3,0 V");
  assert.equal(libelleProfil({ type: "sinus", min_v: 2, max_v: 6, periode_mm: 20 }), "sinus 2–6 V / 20 mm");
  assert.equal(libelleProfil({ type: "perso", noeuds: [[0, 1], [0.3, 2], [0.6, 3], [1, 4]] }), "perso · 4 nœuds");
});

test("bornes de vitesse, durée et Z : vide, NaN, négatif, trop grand", () => {
  assert.equal(borneVitesse("abc"), 1); assert.equal(borneVitesse(500), 100); assert.equal(borneVitesse(30), 30);
  assert.equal(borneDuree(0), 0.05); assert.equal(borneDuree(""), 0.05); assert.equal(borneDuree(999), 60);
  assert.equal(borneZ(-4), 0); assert.equal(borneZ("x"), 0); assert.equal(borneZ(56.56), 56.56);
});
