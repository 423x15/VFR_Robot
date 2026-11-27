import test from "node:test";
import assert from "node:assert/strict";
import { creerProjet, projetCourant, projetExiste, oublierProjetCourant } from "../js/pages/atelier/projet.js";
import { recetteInitiale, dureeTotale } from "../js/pages/atelier/modele.js";

const plateau = { largeur: 320, profondeur: 300, calibre: true };
const pt = (x, y) => ({ type: "point", x, y });
const trois = () => { const p = creerProjet(recetteInitiale(null)); p.ajouter([pt(10, 10), pt(20, 20), pt(30, 30)]); return p; };
const ids = (p) => p.etat().elements.map((e) => e.id);

test("ajouter : identifiants e1..e3, numéros 1..3, jamais réutilisés", () => {
  const p = trois();
  assert.deepEqual(ids(p), ["e1", "e2", "e3"]);
  assert.deepEqual(p.resumes().map((r) => r.numero), [1, 2, 3]);
  p.supprimer("e2");
  assert.deepEqual(p.ajouter([pt(1, 1)]), ["e4"]);
  assert.deepEqual(ids(p), ["e1", "e3", "e4"]);
});

test("réordonner : la sélection suit l'élément", () => {
  const p = trois();
  p.selectionner("e3");
  p.reordonner("e3", 0);
  assert.deepEqual(ids(p), ["e3", "e1", "e2"]);
  assert.equal(p.etat().selection, "e3");
});

test("monter / descendre bornés aux extrémités", () => {
  const p = trois();
  p.monter("e1"); assert.deepEqual(ids(p), ["e1", "e2", "e3"]);
  p.descendre("e1"); assert.deepEqual(ids(p), ["e2", "e1", "e3"]);
  p.descendre("e3"); assert.deepEqual(ids(p), ["e2", "e1", "e3"]);
});

test("supprimer l'élément sélectionné : plus de sélection ; autre élément : sélection gardée", () => {
  const p = trois();
  p.selectionner("e2"); p.supprimer("e1");
  assert.equal(p.etat().selection, "e2");
  p.supprimer("e2");
  assert.equal(p.etat().selection, null);
});

test("déplacer : translation bornée au plateau, élément entier", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([pt(319, 10)]);
  p.deplacer("e1", 10, -50, plateau);
  const e = p.etat().elements[0];
  assert.equal(e.x, 320); assert.equal(e.y, 0);
  p.ajouter([{ type: "cordon", forme: "ligne", chemin: [[100, 10], [200, 10]], params: { longueur: 100 } }]);
  p.deplacer("e2", 500, 0, plateau);
  assert.deepEqual(p.etat().elements[1].chemin, [[220, 10], [320, 10]]);
});

test("déplacer une poignée de ligne : extrémité bornée au plateau, longueur recalculée", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([{ type: "cordon", forme: "ligne", chemin: [[0, 0], [100, 0]], params: { longueur: 100 } }]);
  p.deplacerPoignee("e1", 1, 400, 0, plateau);
  const e = p.etat().elements[0];
  assert.deepEqual(e.chemin[1], [320, 0]);
  assert.equal(e.params.longueur, 320);
});

test("modifierElement : bornes, null = retour à la recette", () => {
  const p = trois();
  p.modifierElement("e1", { debit_v: 99 });
  assert.equal(p.etat().elements[0].debit_v, 10);
  p.modifierElement("e1", { duree_s: 0 });
  assert.equal(p.etat().elements[0].duree_s, 0.1);
  p.modifierElement("e1", { duree_s: null });
  assert.equal(p.etat().elements[0].duree_s, null);
  p.modifierElement("e1", { debit_v: Number.NaN });
  assert.equal(p.etat().elements[0].debit_v, 0);
});

test("modifierRecette : bornes et texte", () => {
  const p = trois();
  p.modifierRecette({ vitesse_mm_s: 5000, materiau: "Silicone A", z_deplacement_mm: -2 });
  const r = p.etat().recette;
  assert.equal(r.vitesse_mm_s, 100); assert.equal(r.materiau, "Silicone A"); assert.equal(r.z_deplacement_mm, 0);
});

test("abonner : notifié à chaque changement, plus après désabonnement", () => {
  const p = trois();
  let n = 0;
  const off = p.abonner(() => n++);
  p.selectionner("e1"); p.supprimer("e2");
  assert.equal(n, 2);
  off(); p.selectionner("e3");
  assert.equal(n, 2);
});

test("totaux cohérents avec dureeTotale", () => {
  const p = trois();
  const t = p.totaux();
  assert.equal(t.nb, 3);
  assert.equal(t.duree_s, dureeTotale(p.etat().elements, p.etat().recette));
});

test("projetCourant : même objet d'un appel à l'autre, jusqu'à oubli", () => {
  oublierProjetCourant();
  assert.equal(projetExiste(), false);
  const a = projetCourant(recetteInitiale(null));
  assert.equal(projetCourant(recetteInitiale(null)), a);
  assert.equal(projetExiste(), true);
  oublierProjetCourant();
  assert.notEqual(projetCourant(recetteInitiale(null)), a);
});

// ---------------------------------------------------------------- Recettes : charger, instantané, modifié

test("charger : copie profonde, source, compteur d'identifiants au-delà des ids chargés", () => {
  const p = creerProjet(recetteInitiale(null));
  const els = [{ id: "e1", type: "point", x: 5, y: 5 }, { id: "e7", type: "point", x: 9, y: 9 }];
  const recette = { ...recetteInitiale(null), nom: "Démo" };
  p.charger({ id: "demo-1", recette, elements: els });
  els[0].x = 999; recette.nom = "changé";
  assert.equal(p.etat().elements[0].x, 5);
  assert.equal(p.etat().recette.nom, "Démo");
  assert.equal(p.source().id, "demo-1");
  const [nouveau] = p.ajouter([pt(1, 1)]);
  assert.equal(nouveau, "e8");
});

test("modifie : faux après charger, vrai après déplacement, faux après marquerEnregistre", () => {
  const p = creerProjet(recetteInitiale(null));
  p.charger({ id: "a", recette: recetteInitiale(null), elements: [{ id: "e1", type: "point", x: 5, y: 5, debit_v: null, duree_s: null, z_depot_mm: null }] });
  assert.equal(p.modifie(), false);
  p.deplacer("e1", 10, 0, plateau);
  assert.equal(p.modifie(), true);
  p.marquerEnregistre("a");
  assert.equal(p.modifie(), false);
  assert.equal(p.source().id, "a");
});

test("modifie : sans source, vrai dès le premier élément ; nouveau remet source à null", () => {
  const p = creerProjet(recetteInitiale(null));
  assert.equal(p.modifie(), false);
  p.ajouter([pt(1, 1)]);
  assert.equal(p.modifie(), true);
  p.marquerEnregistre("x");
  p.nouveau(recetteInitiale(null));
  assert.equal(p.source(), null);
  assert.equal(p.etat().elements.length, 0);
});

test("instantané : ne dépend pas de la sélection", () => {
  const p = trois();
  const a = p.instantane();
  p.selectionner("e2");
  assert.equal(p.instantane(), a);
});

test("source : la version est retenue (charger, marquerEnregistre) et l'instantané peut être fourni", () => {
  const p = creerProjet(recetteInitiale(null));
  p.charger({ id: "a", version: 3, recette: recetteInitiale(null), elements: [] });
  assert.equal(p.source().version, 3);
  p.ajouter([pt(1, 1)]);
  const avant = p.instantane();
  p.ajouter([pt(2, 2)]);                                  // retouche pendant l'envoi
  p.marquerEnregistre("a", 4, avant);
  assert.equal(p.source().version, 4);
  assert.equal(p.modifie(), true);
});
