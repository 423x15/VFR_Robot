import test from "node:test";
import assert from "node:assert/strict";
import { arretsAssistant, enregistrerZ, PAS_ARRET_MM } from "../js/pages/atelier/assistant-z.js";
import { creerProjet } from "../js/pages/atelier/projet.js";
import { formeDepuisGeste } from "../js/pages/atelier/formes.js";
import { recetteInitiale } from "../js/pages/atelier/modele.js";
import { pointSurChemin } from "../js/pages/atelier/courbe.js";
import { niveauxPave } from "../js/pages/manuel/pave.js";

const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≈ ${b}`);
const projetAvec = (brouillon) => { const p = creerProjet(recetteInitiale(null)); p.ajouter([brouillon]); return p; };
const forme = (outil, p0, p1) => { const f = formeDepuisGeste(outil, p0, p1); return { type: "cordon", forme: f.forme, chemin: f.chemin, params: f.params }; };
const el1 = (p) => p.etat().elements[0];

test("PAS_ARRET_MM vaut 50", () => assert.equal(PAS_ARRET_MM, 50));

test("rectangle 40×20 sans arrondi : 4 arrêts aux sommets, dans l'ordre des points", () => {
  const p = projetAvec(forme("rectangle", [10, 10], [50, 30]));
  const a = arretsAssistant(el1(p));
  assert.deepEqual(a.map((x) => [x.u, x.v]), [[10, 10], [50, 10], [50, 30], [10, 30]]);
  assert.deepEqual(a.map((x) => x.ref), [{ index: 0 }, { index: 1 }, { index: 2 }, { index: 3 }]);
  assert.ok(a.every((x) => x.z === null));
});
test("rectangle arrondi : arrêts au milieu des arcs", () => {
  const p = projetAvec(forme("rectangle", [10, 10], [50, 30]));
  p.reglerPointCle("e1", 0, { rayon_mm: 4 });
  const e = el1(p), a = arretsAssistant(e);
  a.forEach((x, i) => { const m = pointSurChemin(e.params.points_cles, true, i); proche(x.u, m[0]); proche(x.v, m[1]); });
  assert.ok(Math.hypot(a[0].u - 10, a[0].v - 10) > 1);
});
test("ligne : 2 arrêts f=0 et f=1", () => {
  const p = projetAvec(forme("ligne", [0, 0], [100, 0]));
  const a = arretsAssistant(el1(p));
  assert.deepEqual(a.map((x) => x.f), [0, 1]);
  assert.deepEqual(a.map((x) => x.ref), [{ f: 0 }, { f: 1 }]);
  proche(a[1].u, 100);
});
test("cercle : 4 arrêts à f = 0, .25, .5, .75", () => {
  const p = projetAvec(forme("cercle", [100, 100], [140, 100]));
  assert.deepEqual(arretsAssistant(el1(p)).map((x) => x.f), [0, 0.25, 0.5, 0.75]);
});
test("cordon libre de 230 mm : début, fin et arrêts réguliers (6 arrêts)", () => {
  const chemin = Array.from({ length: 231 }, (_, i) => [i, 50]);
  const p = projetAvec({ type: "cordon", forme: "libre", chemin, params: {} });
  const a = arretsAssistant(el1(p));
  assert.equal(a.length, 6);
  a.forEach((x, i) => proche(x.f, i / 5));
  proche(a[5].u, 230);
});
test("Dot : 1 arrêt", () => {
  const p = projetAvec({ type: "point", x: 30, y: 40 });
  assert.deepEqual(arretsAssistant(el1(p)), [{ u: 30, v: 40, f: 0, ref: { point: true }, z: null }]);
});
test("z repris d'un Z déjà enregistré (courbe : h_mm du point ; cordon : repère à cette fraction ; Dot : hauteur_mm)", () => {
  const r = projetAvec(forme("rectangle", [10, 10], [50, 30]));
  r.marquerZ("e1", { index: 2 }, 47.2);
  assert.deepEqual(arretsAssistant(el1(r)).map((x) => x.z), [null, null, 47.2, null]);
  const l = projetAvec(forme("ligne", [0, 0], [100, 0]));
  l.marquerZ("e1", { f: 1 }, 40);
  assert.deepEqual(arretsAssistant(el1(l)).map((x) => x.z), [null, 40]);
  const d = projetAvec({ type: "point", x: 1, y: 1 });
  d.modifierElement("e1", { hauteur_mm: 33 });
  assert.equal(arretsAssistant(el1(d))[0].z, 33);
});
test("enregistrerZ : courbe → point clé, cordon → repère profil_h, Dot → hauteur_mm", () => {
  const r = projetAvec(forme("rectangle", [10, 10], [50, 30]));
  enregistrerZ(r, el1(r), arretsAssistant(el1(r))[1], 46.8);
  assert.equal(el1(r).params.points_cles[1].h_mm, 46.8);
  const l = projetAvec(forme("ligne", [0, 0], [100, 0]));
  enregistrerZ(l, el1(l), arretsAssistant(el1(l))[1], 41);
  assert.deepEqual(el1(l).profil_h.reperes, [[1, 41]]);
  const d = projetAvec({ type: "point", x: 1, y: 1 });
  enregistrerZ(d, el1(d), arretsAssistant(el1(d))[0], 30);
  assert.equal(el1(d).hauteur_mm, 30);
});
test("pavé Z seul : deux vitesses Slow / Fast", () => {
  assert.deepEqual(niveauxPave("z"), [["Slow", 5, 0], ["Fast", 47, 2]]);
  assert.deepEqual(niveauxPave("xyz"), [["Slow", 5, 0], ["Medium", 7, 1], ["Fast", 47, 2]]);
});

import { raisonBloquee } from "../js/pages/atelier/assistant-z.js";
test("raisonBloquee : non connecté, non armé, occupé, non calibré, case « Area clear » décochée, sinon null", () => {
  assert.match(raisonBloquee(null, true), /not connected/);
  assert.match(raisonBloquee({ robot: { connecte: true, arme: false } }, true), /not armed/);
  assert.match(raisonBloquee({ robot: { connecte: true, arme: true, execution: true } }, true), /busy/);
  assert.match(raisonBloquee({ robot: { connecte: true, arme: true } }, false), /not calibrated/);
  assert.match(raisonBloquee({ robot: { connecte: true, arme: true } }, true, false), /Area clear/);
  assert.equal(raisonBloquee({ robot: { connecte: true, arme: true } }, true, true), null);
});
import { attendreFinMouvement, peutEnregistrer } from "../js/pages/atelier/assistant-z.js";
test("attendreFinMouvement : attend la fin de l'action de fond, remonte son erreur", async () => {
  const suite = [{ execution: { en_cours: true } }, { execution: { en_cours: true } }, { execution: { en_cours: false, erreur: null } }];
  let n = 0;
  const ok = await attendreFinMouvement(async () => suite[n++], { delaiMs: 0 });
  assert.deepEqual(ok, { ok: true, erreur: null }); assert.equal(n, 3);
  const ko = await attendreFinMouvement(async () => ({ execution: { en_cours: false, erreur: "robot error FFFF" } }), { delaiMs: 0 });
  assert.deepEqual(ko, { ok: false, erreur: "robot error FFFF" });
  const lent = await attendreFinMouvement(async () => ({ execution: { en_cours: true } }), { delaiMs: 0, maxEssais: 3 });
  assert.equal(lent.ok, false); assert.match(lent.erreur, /still moving/);
});
test("peutEnregistrer : seulement au point où le robot est arrivé, et si ce point n'a pas bougé depuis", () => {
  const arret = { u: 10, v: 20 };
  assert.equal(peutEnregistrer(null, 0, arret), false);
  assert.equal(peutEnregistrer({ index: 1, u: 10, v: 20 }, 0, arret), false);
  assert.equal(peutEnregistrer({ index: 0, u: 15, v: 20 }, 0, arret), false);
  assert.equal(peutEnregistrer({ index: 0, u: 10, v: 20 }, 0, arret), true);
});
test("assistantAFermer : une pièce posée ne ferme PAS l'assistant (hauteurs au-dessus de la pièce) ; démo ou autre sélection, si", async () => {
  const { assistantAFermer } = await import("../js/pages/atelier/assistant-z.js");
  assert.equal(assistantAFermer({ demo: false, selection: "a", assistantId: "a", piece: { id: "p" } }), false);
  assert.equal(assistantAFermer({ demo: false, selection: "a", assistantId: "a", piece: null }), false);
  assert.equal(assistantAFermer({ demo: true, selection: "a", assistantId: "a", piece: null }), true);
  assert.equal(assistantAFermer({ demo: false, selection: "b", assistantId: "a", piece: null }), true);
  assert.equal(assistantAFermer({ demo: false, selection: null, assistantId: "a", piece: null }), true);
});
test("raisonAssistant : sur une pièce dont la position n'a pas été vérifiée au robot, le robot ne descend pas", async () => {
  const { raisonAssistant } = await import("../js/pages/atelier/assistant-z.js");
  const pret = { robot: { connecte: true, arme: true, execution: null } };
  assert.equal(raisonAssistant(pret, true, true, null), null);
  assert.equal(raisonAssistant(pret, true, true, { id: "p", verifiee: true }), null);
  assert.match(raisonAssistant(pret, true, true, { id: "p", verifiee: false }), /Check the part position/);
  assert.match(raisonAssistant(pret, true, false, { id: "p", verifiee: false }), /Area clear/);   // les autres raisons d'abord
});
