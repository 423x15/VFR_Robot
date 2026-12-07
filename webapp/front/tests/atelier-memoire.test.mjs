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

// ---------------------------------------------------------------- revue : formes anciennes, version, restauration partagée
test("restaurer : éléments mal formés (cordon sans chemin, chemin d'un point, point sans x) → false", () => {
  for (const el of [{ type: "cordon" }, { type: "cordon", chemin: [[0, 0]] }, { type: "cordon", chemin: [[0, "a"], [1, 1]] }, { type: "point", y: 1 }]) {
    const s = faux({ "vfr.atelier.projet": JSON.stringify({ recette: recetteInitiale(null), elements: [el] }) });
    assert.equal(restaurer(creerProjet(recetteInitiale(null)), s), false, JSON.stringify(el));
  }
});

test("restaurer : recette incomplète fusionnée sur les valeurs par défaut (jamais NaN)", () => {
  const s = faux({ "vfr.atelier.projet": JSON.stringify({ recette: { nom: "X", vitesse_mm_s: "vite" }, elements: [{ type: "point", x: 1, y: 2 }] }) });
  const p = creerProjet(recetteInitiale(null));
  assert.equal(restaurer(p, s), true);
  const r = p.etat().recette;
  assert.equal(r.nom, "X");
  for (const k of ["vitesse_mm_s", "hauteur_mm", "hauteur_deplacement_mm", "debit_v", "duree_point_s"]) assert.ok(Number.isFinite(r[k]), k);
});

test("aller-retour : la version de la recette est conservée", () => {
  const s = faux(), p = projetAvec();
  p.marquerEnregistre("abc", 4);
  sauvegarder(p, s);
  const q = creerProjet(recetteInitiale(null));
  restaurer(q, s);
  assert.equal(q.source().version, 4);
});

test("projetCourant restaure la mémoire locale à sa création (Recettes et Atelier partagent le même projet)", async () => {
  const { projetCourant, oublierProjetCourant } = await import("../js/pages/atelier/projet.js");
  const p0 = projetAvec(); sauvegarder(p0, faux());
  const s = faux(); sauvegarder(p0, s);
  globalThis.localStorage = s;
  try {
    oublierProjetCourant();
    const p = projetCourant(recetteInitiale(null));
    assert.equal(p.etat().elements.length, 1);
    assert.equal(p.restaure, true);
  } finally { delete globalThis.localStorage; oublierProjetCourant(); }
});
