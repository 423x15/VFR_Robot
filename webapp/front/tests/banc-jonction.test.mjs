import test from "node:test";
import assert from "node:assert/strict";
import { ajuster, positionEssai, requeteEssai } from "../js/pages/banc/jonction.js";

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

test("cercles d'essai côte à côte, tous dans le plateau ; quand il est plein on recommence au début en le disant", () => {
  const plateau = { largeur: 320, profondeur: 300 }, r = 40;
  const places = [];
  for (let n = 0; !places.length || !positionEssai(n, plateau, r).plein; n++) places.push(positionEssai(n, plateau, r));
  assert.ok(places.length >= 4);
  for (const { u, v } of places) assert.ok(u - r >= 0 && u + r <= 320 && v - r >= 0 && v + r <= 300);
  for (let i = 1; i < places.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(places[i].u - places[j].u, places[i].v - places[j].v) >= 2 * r + 10);
  const apres = positionEssai(places.length, plateau, r);
  assert.equal(apres.plein, true); assert.equal(apres.u, places[0].u); assert.equal(apres.v, places[0].v);
  assert.equal(positionEssai(0, plateau, 200), null);                      // cercle plus grand que le plateau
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
