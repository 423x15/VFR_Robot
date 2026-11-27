import test from "node:test";
import assert from "node:assert/strict";
import { creerProjet } from "../js/pages/atelier/projet.js";
import { recetteInitiale } from "../js/pages/atelier/modele.js";
import { sauvegarder, restaurer, effacer } from "../js/pages/atelier/memoire.js";

const faux = (init = {}) => {
  const d = { ...init };
  return { getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = v; }, removeItem: (k) => { delete d[k]; }, d };
};
const projetAvec = () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([{ type: "point", x: 10, y: 20 }]);
  return p;
};

test("aller-retour : éléments, recette et source", () => {
  const s = faux(), p = projetAvec();
  p.marquerEnregistre("abc");
  sauvegarder(p, s);
  const q = creerProjet(recetteInitiale(null));
  assert.equal(restaurer(q, s), true);
  assert.equal(q.etat().elements[0].x, 10);
  assert.equal(q.source().id, "abc");
  assert.equal(q.modifie(), false);
});

test("restaurer : données illisibles ou de mauvaise forme → false, projet inchangé", () => {
  for (const brut of ["{", "null", '{"elements": 3}', '{"elements": [{"x": 1}], "recette": {}}', '"texte"']) {
    const q = creerProjet(recetteInitiale(null));
    assert.equal(restaurer(q, faux({ "vfr.atelier.projet": brut })), false, brut);
    assert.equal(q.etat().elements.length, 0);
  }
  assert.equal(restaurer(creerProjet(recetteInitiale(null)), faux()), false);
});

test("stockage qui lève une exception : jamais d'erreur remontée", () => {
  const casse = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }, removeItem() { throw new Error("x"); } };
  assert.equal(restaurer(creerProjet(recetteInitiale(null)), casse), false);
  assert.doesNotThrow(() => sauvegarder(projetAvec(), casse));
  assert.doesNotThrow(() => effacer(casse));
});

test("effacer retire la sauvegarde", () => {
  const s = faux(); sauvegarder(projetAvec(), s); effacer(s);
  assert.equal(restaurer(creerProjet(recetteInitiale(null)), s), false);
});
