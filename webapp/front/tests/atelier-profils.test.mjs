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
  assert.equal(borneDuree(0), 0.1); assert.equal(borneDuree(""), 0.1); assert.equal(borneDuree(0.05), 0.1); assert.equal(borneDuree(999), 60);
  assert.equal(borneZ(-4), 0); assert.equal(borneZ("x"), 0); assert.equal(borneZ(56.56), 56.56);
});

import { tensionA, courbe, profilPersoDepuis, ajouterNoeudPerso, deplacerNoeudPerso, retirerNoeudPerso } from "../js/pages/atelier/profils.js";

const proche = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test("tensionA : constant, rampe, perso (interpolation linéaire), sinus", () => {
  assert.equal(tensionA({ type: "constant", debit_v: 3 }, 0.7, 100), 3);
  proche(tensionA({ type: "rampe", debut_v: 2, fin_v: 6 }, 0.25, 100), 3);
  const perso = { type: "perso", noeuds: [[0, 2], [0.5, 8], [1, 4]] };
  proche(tensionA(perso, 0.25, 100), 5);
  proche(tensionA(perso, 0.75, 100), 6);
  assert.equal(tensionA(perso, 0, 100), 2);
  assert.equal(tensionA(perso, 1, 100), 4);
  const sinus = { type: "sinus", min_v: 2, max_v: 6, periode_mm: 40 };
  proche(tensionA(sinus, 0, 100), 4);            // milieu
  proche(tensionA(sinus, 0.25, 100), 4 + 2 * Math.sin((2 * Math.PI * 25) / 40));
});

test("courbe : n+1 points de la fraction 0 à 1", () => {
  const c = courbe({ type: "rampe", debut_v: 0, fin_v: 10 }, 100, 10);
  assert.equal(c.length, 11);
  assert.deepEqual(c[0], [0, 0]); assert.deepEqual(c[10], [1, 10]);
});

test("profilPersoDepuis : conserve la courbe courante (constant, rampe, sinus)", () => {
  assert.deepEqual(profilPersoDepuis({ type: "constant", debit_v: 3 }, 100, 3).noeuds, [[0, 3], [1, 3]]);
  assert.deepEqual(profilPersoDepuis(null, 100, 4).noeuds, [[0, 4], [1, 4]]);
  assert.deepEqual(profilPersoDepuis({ type: "rampe", debut_v: 2, fin_v: 6 }, 100, 3).noeuds, [[0, 2], [1, 6]]);
  const s = profilPersoDepuis({ type: "sinus", min_v: 2, max_v: 6, periode_mm: 25 }, 100, 3);
  assert.ok(s.noeuds.length >= 9 && s.noeuds.length <= 41);
  assert.deepEqual(s.noeuds[0][0], 0); assert.deepEqual(s.noeuds.at(-1)[0], 1);
});

test("ajouterNoeudPerso : nœud inséré à sa place avec la tension de la courbe, borné", () => {
  const p = { type: "perso", noeuds: [[0, 2], [1, 6]] };
  const r = ajouterNoeudPerso(p, 0.5, 9);
  assert.deepEqual(r.noeuds, [[0, 2], [0.5, 9], [1, 6]]);
  assert.deepEqual(ajouterNoeudPerso(p, 0.5, 99).noeuds[1], [0.5, 10]);
});

test("deplacerNoeudPerso : extrémités fixes en position, nœuds intérieurs coincés entre leurs voisins", () => {
  const p = { type: "perso", noeuds: [[0, 2], [0.4, 5], [1, 6]] };
  assert.deepEqual(deplacerNoeudPerso(p, 0, 0.3, 7).noeuds[0], [0, 7]);
  assert.deepEqual(deplacerNoeudPerso(p, 2, 0.3, -3).noeuds[2], [1, 0]);
  const m = deplacerNoeudPerso(p, 1, 5, 20).noeuds[1];
  assert.ok(m[0] < 1 && m[0] > 0.99); assert.equal(m[1], 10);
  assert.ok(deplacerNoeudPerso(p, 1, -5, 3).noeuds[1][0] > 0);
});

test("retirerNoeudPerso : jamais une extrémité, jamais sous deux nœuds", () => {
  const p = { type: "perso", noeuds: [[0, 2], [0.4, 5], [1, 6]] };
  assert.equal(retirerNoeudPerso(p, 1).noeuds.length, 2);
  assert.equal(retirerNoeudPerso(p, 0).noeuds.length, 3);
  assert.equal(retirerNoeudPerso(p, 2).noeuds.length, 3);
  assert.equal(retirerNoeudPerso({ type: "perso", noeuds: [[0, 1], [1, 2]] }, 1).noeuds.length, 2);
});
