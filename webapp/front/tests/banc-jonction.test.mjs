import test from "node:test";
import assert from "node:assert/strict";
import { ajuster, prochainePlace, requeteEssai } from "../js/pages/banc/jonction.js";

const config = { vitesse_avance_mm_s: 30, hauteur_depot_mm: 1.5, hauteur_deplacement_mm: 20, materiau: { tension_debit_V: 4 },
  jonction: { longueur_mm: 30, courbure: 0 } };

test("réponses de l'opérateur : manque = plus bombée, bourrelet = plus creuse, transition visible = plus longue", () => {
  const r = { longueur_mm: 30, courbure: 0 };
  assert.deepEqual(ajuster(r, "manque").reglage, { longueur_mm: 30, courbure: 1 });
  assert.deepEqual(ajuster(r, "bourrelet").reglage, { longueur_mm: 30, courbure: -1 });
  assert.deepEqual(ajuster(r, "visible").reglage, { longueur_mm: 40, courbure: 0 });
  assert.deepEqual(ajuster(r, "propre").reglage, r);
  for (const c of ["manque", "bourrelet", "visible", "propre"]) assert.ok(ajuster(r, c).message.length > 10);
});

test("aux butées, rien ne change et le message le dit", () => {
  for (const [r, c] of [[{ longueur_mm: 30, courbure: 4 }, "manque"], [{ longueur_mm: 30, courbure: -4 }, "bourrelet"], [{ longueur_mm: 100, courbure: 0 }, "visible"]]) {
    const a = ajuster(r, c);
    assert.deepEqual(a.reglage, r); assert.match(a.message, /maximum|limit/i);
  }
});

test("cercles d'essai côte à côte, tous dans le plateau, jamais sur un cercle déjà dosé ; plein quand il n'y a plus de place", () => {
  const plateau = { largeur: 320, profondeur: 300 }, faits = [];
  for (let p = prochainePlace(faits, plateau, 40); !p.plein; p = prochainePlace(faits, plateau, 40)) faits.push({ u: p.u, v: p.v, rayon: 40 });
  assert.ok(faits.length >= 4);
  for (const { u, v } of faits) assert.ok(u - 40 >= 0 && u + 40 <= 320 && v - 40 >= 0 && v + 40 <= 300);
  for (let i = 1; i < faits.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(faits[i].u - faits[j].u, faits[i].v - faits[j].v) >= 90);
  assert.equal(prochainePlace([], plateau, 200), null);                      // cercle plus grand que le plateau
});

test("changer de rayon en cours de plaque ne fait pas retomber sur un cercle déjà dosé", () => {
  const plateau = { largeur: 320, profondeur: 300 }, faits = [];
  for (let i = 0; i < 3; i++) faits.push({ ...prochainePlace(faits, plateau, 50), rayon: 50 });
  for (const rayon of [10, 25, 40, 60]) {
    const p = prochainePlace(faits, plateau, rayon);
    if (p && !p.plein) for (const f of faits) assert.ok(Math.hypot(p.u - f.u, p.v - f.v) >= rayon + f.rayon + 5, `rayon ${rayon}`);
  }
});

test("requête du cercle d'essai : un cercle fermé avec la rampe du Banc, au débit du matériau", () => {
  const q = requeteEssai(config, { u: 60, v: 60 }, 40, { sansDosage: false, debitV: 4, epaisseurMm: 2 });
  assert.equal(q.sans_dosage, false); assert.equal(q.epaisseur_mm, 2); assert.equal(q.elements.length, 1);
  const c = q.elements[0];
  assert.equal(c.vitesse_mm_s, 30); assert.equal(c.hauteur_mm, 1.5);
  assert.equal(c.tensions[0], 0); assert.equal(c.tensions.at(-1), 0); assert.ok(Math.abs(Math.max(...c.tensions) - 4) < 1e-9);
  const bombe = requeteEssai({ ...config, jonction: { longueur_mm: 30, courbure: 3 } }, { u: 60, v: 60 }, 40, { sansDosage: false, debitV: 4, epaisseurMm: 0 });
  assert.ok(bombe.elements[0].tensions[15] > c.tensions[15] + 0.3);
  assert.equal(requeteEssai(config, { u: 60, v: 60 }, 40, { sansDosage: true, debitV: 4, epaisseurMm: 0 }).sans_dosage, true);
});
