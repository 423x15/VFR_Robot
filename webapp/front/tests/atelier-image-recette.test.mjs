// Image de fond d'une recette : elle suit le projet de l'Atelier (ouverture, mémoire locale, démo, vue Live).
import test from "node:test";
import assert from "node:assert/strict";
import { creerProjet, champImage } from "../js/pages/atelier/projet.js";
import { recetteInitiale } from "../js/pages/atelier/modele.js";
import { sauvegarder, restaurer } from "../js/pages/atelier/memoire.js";
import { creerDemo } from "../js/pages/atelier/demo.js";
import { dessinSvg } from "../js/pages/recettes/live-modele.js";
import { vignetteSvg } from "../js/pages/recettes/modele.js";

const FOND = { id: "0123456789abcdef", u: 100, v: 80, largeur_mm: 60 };
const projet = () => creerProjet(recetteInitiale(null));
const charge = (p, image_fond = FOND) => { p.charger({ id: "r", recette: recetteInitiale(null), elements: [], image_fond }); return p; };
const faux = () => { const d = {}; return { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = v; } }; };

test("le projet garde l'image de la recette ; un nouveau projet n'en a pas", () => {
  const p = charge(projet());
  assert.deepEqual(p.etat().image_fond, FOND);
  p.nouveau(recetteInitiale(null));
  assert.equal(p.etat().image_fond, null);
});

test("image abîmée ignorée", () => {
  for (const mauvais of [{ ...FOND, id: "../x" }, { ...FOND, u: "a" }, { ...FOND, largeur_mm: 0 }, "x"])
    assert.equal(charge(projet(), mauvais).etat().image_fond, null);
});

test("déplacer ou retirer l'image", () => {
  const p = charge(projet());
  p.reglerImageFond({ ...FOND, u: 10 });
  assert.equal(p.etat().image_fond.u, 10);
  p.reglerImageFond(false);                        // retirée par l'opérateur
  assert.equal(p.etat().image_fond, false);
});

test("déplacer ou retirer l'image marque la recette comme modifiée", () => {
  for (const suite of [{ ...FOND, u: 10 }, false]) {
    const p = charge(projet());
    assert.equal(p.modifie(), false);
    p.reglerImageFond(suite);
    assert.equal(p.modifie(), true);
  }
});

test("enregistrement : null seulement si l'image a été retirée, rien si le projet n'en a jamais eu", () => {
  assert.deepEqual(champImage(FOND), { image_fond: FOND });
  assert.deepEqual(champImage(false), { image_fond: null });
  assert.deepEqual(champImage(null), {});
  const p = charge(projet()), s = faux();
  p.reglerImageFond(false);
  sauvegarder(p, s);
  const q = projet();
  restaurer(q, s);
  assert.equal(q.etat().image_fond, false);         // le retrait survit au rechargement de la page
});

test("mémoire locale et sortie de démo : l'image revient", () => {
  const p = charge(projet()), s = faux();
  sauvegarder(p, s);
  const q = projet();
  restaurer(q, s);
  assert.deepEqual(q.etat().image_fond, FOND);
  const demo = creerDemo(q);
  demo.entrer();
  assert.equal(q.etat().image_fond, null);
  demo.sortir();
  assert.deepEqual(q.etat().image_fond, FOND);
});

test("vue Live : image centrée sous le dessin, absente sans image", () => {
  const plateau = { largeur: 200, profondeur: 100 };
  const svg = dessinSvg({ id: "a", elements: [], image_fond: FOND }, plateau, null);
  assert.match(svg, /<image href="\/api\/images\/0123456789abcdef" x="70" y="-2920" width="60" height="6000" preserveAspectRatio="xMidYMid meet"/);
  assert.doesNotMatch(dessinSvg({ id: "a", elements: [] }, plateau, null), /<image/);
  assert.doesNotMatch(dessinSvg({ id: "a", elements: [], image_fond: { ...FOND, id: '"><x' } }, plateau, null), /<image/);
});

test("carte de la page Recipes : image sous le tracé, à l'échelle de la vignette", () => {
  const plateau = { largeur: 640, profondeur: 600 };                // vignette 320 × 300 : moitié
  const svg = vignetteSvg([], plateau, {}, FOND);
  assert.match(svg, /<image href="\/api\/images\/0123456789abcdef" x="70" y="-2920" width="60" height="6000"[^>]* transform="scale\(0.5 0.5\)"/);
  assert.doesNotMatch(vignetteSvg([], plateau, {}), /<image/);
  assert.doesNotMatch(vignetteSvg([], plateau, {}, { ...FOND, id: '"><x' }), /<image/);
});
