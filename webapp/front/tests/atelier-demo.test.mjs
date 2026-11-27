import test from "node:test";
import assert from "node:assert/strict";
import { creerProjet } from "../js/pages/atelier/projet.js";
import { recetteInitiale } from "../js/pages/atelier/modele.js";
import { creerDemo, peutEntrer, peutQuitter, creerAppuiLong } from "../js/pages/atelier/demo.js";

function projetAvecDeuxPoints() {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([{ type: "point", x: 10, y: 10 }, { type: "point", x: 20, y: 20 }]);
  return p;
}

test("entrer : même recette, plus aucun élément, sauvegarde interdite", () => {
  const p = projetAvecDeuxPoints(), recette = p.etat().recette;
  const demo = creerDemo(p);
  demo.entrer();
  assert.equal(p.etat().elements.length, 0);
  assert.deepEqual(p.etat().recette, recette);
  assert.equal(demo.actif(), true);
  assert.equal(demo.peutSauvegarder(), false);
});

test("sortir : les éléments d'avant la démo reviennent, ceux du prospect disparaissent", () => {
  const p = projetAvecDeuxPoints();
  const demo = creerDemo(p);
  demo.entrer();
  p.ajouter([{ type: "point", x: 1, y: 1 }]);
  demo.sortir();
  assert.equal(p.etat().elements.length, 2);
  assert.equal(demo.actif(), false);
  assert.equal(demo.peutSauvegarder(), true);
});

test("sortir : une recette enregistrée reste liée et non modifiée", () => {
  const p = projetAvecDeuxPoints();
  p.marquerEnregistre("r1", 3);
  const demo = creerDemo(p);
  demo.entrer(); demo.sortir();
  assert.equal(p.source().id, "r1");
  assert.equal(p.modifie(), false);
});

test("sortir : la sauvegarde est de nouveau permise pendant la restauration", () => {
  const p = projetAvecDeuxPoints();
  const demo = creerDemo(p);
  demo.entrer();
  const vu = [];
  p.abonner(() => vu.push(demo.peutSauvegarder()));
  demo.sortir();
  assert.equal(vu.at(-1), true);
});

test("entrée et sortie refusées pendant une exécution", () => {
  assert.equal(peutEntrer({ enCours: true }).ok, false);
  assert.equal(peutQuitter({ enCours: true }).raison, "Exécution en cours");
  assert.equal(peutEntrer({ enCours: false }).ok, true);
  assert.equal(peutQuitter({ enCours: false }).ok, true);
});

function planificateur() {
  const t = { echeance: null, n: 0 };
  return { t, planifier: (f) => { t.n++; t.echeance = f; return t.n; }, annuler: () => { t.echeance = null; } };
}

test("appui long relâché avant l'échéance : pas de sortie", () => {
  const { t, planifier, annuler } = planificateur();
  let valide = 0;
  const a = creerAppuiLong({ planifier, annuler, onValide: () => valide++ });
  a.debut(); a.fin();
  assert.equal(t.echeance, null);
  assert.equal(valide, 0);
  assert.equal(a.enCours(), false);
});

test("appui long mené à terme : une seule validation, un seul minuteur", () => {
  const { t, planifier, annuler } = planificateur();
  let valide = 0;
  const a = creerAppuiLong({ planifier, annuler, onValide: () => valide++ });
  a.debut(); a.debut();
  assert.equal(t.n, 1);
  t.echeance();
  assert.equal(valide, 1);
  assert.equal(a.enCours(), false);
});

test("appui long : une sortie devenue interdite pendant l'appui (exécution démarrée) n'aboutit pas", () => {
  const { t, planifier, annuler } = planificateur();
  let valide = 0, autorise = true;
  const a = creerAppuiLong({ planifier, annuler, peutValider: () => autorise, onValide: () => valide++ });
  a.debut(); autorise = false; t.echeance();
  assert.equal(valide, 0);
  assert.equal(a.enCours(), false);
});
