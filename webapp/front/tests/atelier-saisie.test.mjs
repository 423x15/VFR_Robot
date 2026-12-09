import test from "node:test";
import assert from "node:assert/strict";
import { creerSaisie } from "../js/pages/atelier/saisie.js";

const plateau = { largeur: 320, profondeur: 300, calibre: true };
function creer() {
  const j = { vues: [], selections: [], deplacements: [], poignees: [], ajouts: [] };
  const s = creerSaisie({
    plateau,
    onVue: (v) => j.vues.push(v), onSelection: (id) => j.selections.push(id),
    onDeplacer: (id, du, dv) => j.deplacements.push([id, du, dv]),
    onPoignee: (id, i, u, v) => j.poignees.push([id, i, u, v]),
    onAjouter: (els) => j.ajouts.push(els),
  });
  return { s, j };
}
const ev = (phase, id, type, u, v, extra = {}) => ({ phase, id, type, u, v, du: 0, dv: 0, cible: null, px: u, py: v, ...extra });
function trait(s, type, pts, id = 1) {
  s.pointeur(ev("down", id, type, ...pts[0]));
  for (const p of pts.slice(1)) s.pointeur(ev("move", id, type, ...p));
  s.pointeur(ev("up", id, type, ...pts[pts.length - 1]));
}

test("Dessiner + souris + cordon libre : le trait devient un brouillon valide", () => {
  const { s } = creer();
  s.choisirOutil("libre");
  assert.equal(s.mode, "dessiner");
  trait(s, "mouse", [[10, 10], [20, 10], [30, 10], [40, 10]]);
  assert.equal(s.brouillon.points.length, 4);
  assert.equal(s.texteBandeau(), "Freehand bead in progress · 4 points");
  const r = s.validerBrouillon();
  assert.equal(r.ok, true);
  assert.equal(r.elements[0].type, "cordon");
  assert.equal(r.elements[0].forme, "libre");
  assert.equal(s.brouillon, null);
});

test("Dessiner + doigt : rien n'est dessiné, la vue se déplace (rejet de la paume)", () => {
  const { s, j } = creer();
  s.choisirOutil("libre");
  s.pointeur(ev("down", 2, "touch", 10, 10, { px: 100, py: 100 }));
  s.pointeur(ev("move", 2, "touch", 15, 10, { du: 5, dv: 0, px: 105, py: 100 }));
  s.pointeur(ev("up", 2, "touch", 15, 10));
  assert.equal(s.brouillon, null);
  assert.deepEqual(j.vues.at(-1), { deplacement: [5, 0] });
});

test("stylet en train de tracer + pincement à deux doigts : tracé intact, vue gelée (pas de zoom ni de déplacement)", () => {
  const { s, j } = creer();
  s.choisirOutil("libre");
  s.pointeur(ev("down", 1, "pen", 10, 10));
  s.pointeur(ev("move", 1, "pen", 20, 10));
  s.pointeur(ev("down", 2, "touch", 0, 0, { px: 0, py: 0 }));
  s.pointeur(ev("down", 3, "touch", 100, 0, { px: 100, py: 0 }));
  s.pointeur(ev("move", 3, "touch", 100, 0, { px: 200, py: 0 }));
  assert.equal(s.brouillon.points.length, 2);
  assert.deepEqual(j.vues, []);
});

test("après le tracé, un pincement zoome de nouveau", () => {
  const { s, j } = creer();
  s.pointeur(ev("down", 2, "touch", 0, 0, { px: 0, py: 0 }));
  s.pointeur(ev("down", 3, "touch", 100, 0, { px: 100, py: 0 }));
  s.pointeur(ev("move", 3, "touch", 100, 0, { px: 200, py: 0 }));
  assert.equal(j.vues.find((v) => v.pincement).pincement.facteur, 2);
});

test("le doigt ne déplace pas la vue pendant un tracé au stylet", () => {
  const { s, j } = creer();
  s.choisirOutil("libre");
  s.pointeur(ev("down", 1, "pen", 10, 10));
  s.pointeur(ev("down", 2, "touch", 100, 100, { px: 100, py: 100 }));
  s.pointeur(ev("move", 2, "touch", 150, 100, { du: 20, px: 150, py: 100 }));
  assert.deepEqual(j.vues, []);
});

test("brouillon supprimé pendant un geste (autre outil, Annuler, Valider) : le geste suivant ne plante pas", () => {
  const actions = [(s) => s.choisirOutil("ligne"), (s) => s.annulerBrouillon(), (s) => s.validerBrouillon()];
  for (const agir of actions) {
    const { s } = creer();
    s.choisirOutil("libre");
    s.pointeur(ev("down", 1, "pen", 10, 10)); s.pointeur(ev("move", 1, "pen", 40, 10));
    agir(s);
    assert.doesNotThrow(() => { s.pointeur(ev("move", 1, "pen", 60, 10)); s.pointeur(ev("up", 1, "pen", 60, 10)); });
    assert.equal(s.brouillon, null);
  }
});

test("tremblote à l'appui (moins de 5 px) : pas de translation, et l'appui désélectionne toujours", () => {
  const { s, j } = creer();
  s.pointeur(ev("down", 1, "pen", 10, 10, { cible: "e2", px: 100, py: 100 }));
  s.pointeur(ev("move", 1, "pen", 11, 10, { cible: "e2", du: 0.5, px: 102, py: 101 }));
  assert.deepEqual(j.deplacements, []);
  s.pointeur(ev("up", 1, "pen", 11, 10, { cible: "e2" }));
  const b = creer();
  b.s.pointeur(ev("down", 1, "pen", 50, 50, { px: 100, py: 100 }));
  b.s.pointeur(ev("move", 1, "pen", 51, 50, { du: 0.5, px: 102, py: 100 }));
  b.s.pointeur(ev("up", 1, "pen", 51, 50));
  assert.deepEqual(b.j.selections, [null]);
  assert.deepEqual(b.j.vues, []);
});

test("cancel en plein geste : le brouillon d'avant le geste est conservé", () => {
  const { s } = creer();
  s.choisirOutil("point");
  s.pointeur(ev("down", 1, "pen", 10, 10)); s.pointeur(ev("up", 1, "pen", 10, 10));
  s.pointeur(ev("down", 1, "pen", 50, 50));
  s.pointeur(ev("cancel", 1, "pen", 50, 50));
  assert.equal(s.brouillon.nb, 1);
});

test("Naviguer + stylet sur un élément : sélection puis translation ; doigt sur le vide : déplace la vue", () => {
  const { s, j } = creer();
  s.pointeur(ev("down", 1, "pen", 10, 10, { cible: "e2" }));
  s.pointeur(ev("move", 1, "pen", 15, 10, { cible: "e2", du: 5, dv: 0 }));
  s.pointeur(ev("up", 1, "pen", 15, 10, { cible: "e2" }));
  assert.deepEqual(j.selections, ["e2"]);
  assert.deepEqual(j.deplacements, [["e2", 5, 0]]);
  s.pointeur(ev("down", 1, "touch", 100, 100));
  s.pointeur(ev("move", 1, "touch", 108, 100, { du: 8, dv: 0 }));
  s.pointeur(ev("up", 1, "touch", 108, 100));
  assert.deepEqual(j.vues.at(-1), { deplacement: [8, 0] });
});

// ---- Sélection multiple (2026-12-08) : cadre à la souris / au stylet, Maj + clic, la vue reste au doigt
function creerMulti() {
  const j = { vues: [], selections: [], cadres: [], bascules: [] };
  const s = creerSaisie({ plateau, onVue: (v) => j.vues.push(v), onSelection: (id) => j.selections.push(id),
    onCadre: (c) => j.cadres.push(c), onBasculer: (id) => j.bascules.push(id) });
  return { s, j };
}

test("souris ou stylet glissé sur le vide : un cadre de sélection (rectangle normalisé), pas de déplacement de vue", () => {
  for (const type of ["mouse", "pen"]) {
    const { s, j } = creerMulti();
    s.pointeur(ev("down", 1, type, 100, 80, { px: 100, py: 80 }));
    s.pointeur(ev("move", 1, type, 40, 120, { du: -60, dv: 40, px: 40, py: 120 }));
    assert.deepEqual(s.cadre, { u0: 40, v0: 80, u1: 100, v1: 120 });
    s.pointeur(ev("up", 1, type, 40, 120, { px: 40, py: 120 }));
    assert.deepEqual(j.cadres, [{ u0: 40, v0: 80, u1: 100, v1: 120 }]);
    assert.equal(s.cadre, null);
    assert.deepEqual(j.vues, []);
    assert.deepEqual(j.selections, []);
  }
});

test("cadre annulé (cancel) : rien n'est sélectionné", () => {
  const { s, j } = creerMulti();
  s.pointeur(ev("down", 1, "mouse", 100, 80, { px: 100, py: 80 }));
  s.pointeur(ev("move", 1, "mouse", 40, 120, { px: 40, py: 120 }));
  s.pointeur(ev("cancel", 1, "mouse", 40, 120, { px: 40, py: 120 }));
  assert.deepEqual(j.cadres, []);
  assert.equal(s.cadre, null);
});

test("barre d'espace ou bouton du milieu : la souris déplace la vue au lieu de tracer un cadre", () => {
  const a = creerMulti();
  a.s.espace = true;
  a.s.pointeur(ev("down", 1, "mouse", 100, 100, { px: 100, py: 100 }));
  a.s.pointeur(ev("move", 1, "mouse", 108, 100, { du: 8, dv: 0, px: 108, py: 100 }));
  a.s.pointeur(ev("up", 1, "mouse", 108, 100, { px: 108, py: 100 }));
  assert.deepEqual(a.j.vues, [{ deplacement: [8, 0] }]);
  assert.deepEqual(a.j.cadres, []);
  const b = creerMulti();
  b.s.pointeur(ev("down", 1, "mouse", 100, 100, { px: 100, py: 100, bouton: 1 }));
  b.s.pointeur(ev("move", 1, "mouse", 108, 100, { du: 8, dv: 0, px: 108, py: 100 }));
  b.s.pointeur(ev("up", 1, "mouse", 108, 100, { px: 108, py: 100 }));
  assert.deepEqual(b.j.vues, [{ deplacement: [8, 0] }]);
});

test("Maj + clic sur un élément : bascule dans la sélection, sans sélection simple ni déplacement", () => {
  const { s, j } = creerMulti();
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e2", shift: true }));
  s.pointeur(ev("move", 1, "mouse", 20, 10, { cible: "e2", shift: true, du: 10, px: 20 }));
  s.pointeur(ev("up", 1, "mouse", 20, 10, { cible: "e2", shift: true }));
  assert.deepEqual(j.bascules, ["e2"]);
  assert.deepEqual(j.selections, []);
});

test("un clic bref sur le vide (souris) désélectionne toujours", () => {
  const { s, j } = creerMulti();
  s.pointeur(ev("down", 1, "mouse", 100, 100, { px: 100, py: 100 }));
  s.pointeur(ev("up", 1, "mouse", 100, 100, { px: 100, py: 100 }));
  assert.deepEqual(j.selections, [null]);
  assert.deepEqual(j.cadres, []);
});

test("Naviguer : un appui bref sur le vide désélectionne", () => {
  const { s, j } = creer();
  s.pointeur(ev("down", 1, "mouse", 100, 100)); s.pointeur(ev("up", 1, "mouse", 100, 100));
  assert.deepEqual(j.selections, [null]);
});

test("Naviguer : une poignée de ligne appelle onPoignee", () => {
  const { s, j } = creer();
  s.pointeur(ev("down", 1, "pen", 10, 10, { cible: "e1#1" }));
  s.pointeur(ev("move", 1, "pen", 30, 10, { cible: "e1#1", du: 20 }));
  assert.deepEqual(j.poignees.at(-1), ["e1", 1, 30, 10]);
});

test("outil Point : trois appuis = un brouillon de 3 points", () => {
  const { s } = creer();
  s.choisirOutil("point");
  for (const [u, v] of [[10, 10], [20, 20], [30, 30]]) { s.pointeur(ev("down", 1, "pen", u, v)); s.pointeur(ev("up", 1, "pen", u, v)); }
  assert.equal(s.brouillon.nb, 3);
  assert.equal(s.texteBandeau(), "Dot · 3 dots");
  const r = s.validerBrouillon();
  assert.equal(r.elements.length, 3);
  assert.deepEqual(r.elements[0], { type: "point", x: 10, y: 10 });
});

test("outil Cercle : glisser du centre au bord donne un cercle de rayon 40", () => {
  const { s } = creer();
  s.choisirOutil("cercle");
  trait(s, "pen", [[50, 50], [70, 50], [90, 50]]);
  const r = s.validerBrouillon();
  assert.equal(r.ok, true);
  assert.equal(r.elements[0].forme, "cercle");
  assert.equal(r.elements[0].params.rayon, 40);
});

test("appui sans mouvement en libre ou en cercle : validation refusée", () => {
  for (const outil of ["libre", "cercle"]) {
    const { s } = creer();
    s.choisirOutil(outil);
    s.pointeur(ev("down", 1, "mouse", 50, 50)); s.pointeur(ev("up", 1, "mouse", 50, 50));
    assert.equal(s.validerBrouillon().ok, false, outil);
  }
});

test("point hors plateau : refus nommant les points, brouillon conservé", () => {
  const { s } = creer();
  s.choisirOutil("libre");
  trait(s, "mouse", [[10, 10], [200, 10], [321, 10], [330, 10]]);
  const r = s.validerBrouillon();
  assert.equal(r.ok, false);
  assert.match(r.message, /path outside the table: points no. 3, 4 \(table 320 × 300 mm\)/);
  assert.notEqual(s.brouillon, null);
});

test("changer d'outil avec un brouillon l'annule ; Sélectionner passe en Naviguer", () => {
  const { s } = creer();
  s.choisirOutil("libre");
  trait(s, "mouse", [[10, 10], [20, 10]]);
  s.choisirOutil("ligne");
  assert.equal(s.brouillon, null);
  assert.equal(s.message, "Path cancelled");
  s.choisirOutil("selection");
  assert.equal(s.mode, "naviguer");
});

test("annulerBrouillon vide le brouillon", () => {
  const { s } = creer();
  s.choisirOutil("libre");
  trait(s, "mouse", [[10, 10], [20, 10]]);
  s.annulerBrouillon();
  assert.equal(s.brouillon, null);
});

import { outilDepuisTouche } from "../js/pages/atelier/saisie.js";

test("raccourcis V P C U L R O S N ; modificateurs et Échap ignorés (Échap = ARRÊT global)", () => {
  const attendu = { KeyV: "selection", KeyP: "point", KeyC: "libre", KeyL: "ligne", KeyR: "rectangle", KeyO: "cercle", KeyS: "spirale", KeyN: "sinusoide", KeyU: "courbe" };
  for (const [code, outil] of Object.entries(attendu)) assert.equal(outilDepuisTouche({ code }), outil, code);
  assert.equal(outilDepuisTouche({ code: "KeyC", ctrlKey: true }), null);
  assert.equal(outilDepuisTouche({ code: "KeyC", metaKey: true }), null);
  assert.equal(outilDepuisTouche({ code: "KeyC", altKey: true }), null);
  assert.equal(outilDepuisTouche({ code: "Escape" }), null);
});

// ---- Mode démo : le prospect trace, rien d'autre n'est possible
test("démo : outil libre et mode dessiner, non modifiables", () => {
  const { s } = creer();
  s.activerDemo(true);
  assert.equal(s.demo, true);
  assert.equal(s.outil, "libre");
  assert.equal(s.mode, "dessiner");
  s.choisirOutil("ligne"); s.choisirMode("naviguer");
  assert.equal(s.outil, "libre");
  assert.equal(s.mode, "dessiner");
});

test("démo : un trait au stylet est validé tout seul en cordon libre", () => {
  const { s, j } = creer();
  s.activerDemo(true);
  trait(s, "pen", [[10, 10], [20, 10], [30, 10]]);
  assert.equal(j.ajouts.length, 1);
  assert.equal(j.ajouts[0][0].type, "cordon");
  assert.equal(j.ajouts[0][0].forme, "libre");
  assert.equal(s.brouillon, null);
});

test("démo : un appui bref devient un point", () => {
  const { s, j } = creer();
  s.activerDemo(true);
  trait(s, "pen", [[50, 50]]);
  assert.deepEqual(j.ajouts[0], [{ type: "point", x: 50, y: 50 }]);
});

test("démo : le doigt dessine et la vue ne bouge pas", () => {
  const { s, j } = creer();
  s.activerDemo(true);
  trait(s, "touch", [[10, 10], [30, 10]]);
  assert.equal(j.ajouts.length, 1);
  assert.equal(j.ajouts[0][0].type, "cordon");
  assert.deepEqual(j.vues, []);
});

test("démo : un second pointeur posé pendant un tracé ne le détourne pas", () => {
  const { s, j } = creer();
  s.activerDemo(true);
  s.pointeur(ev("down", 1, "pen", 10, 10));
  s.pointeur(ev("move", 1, "pen", 20, 10));
  s.pointeur(ev("down", 2, "touch", 100, 100, { px: 100, py: 100 }));
  s.pointeur(ev("up", 2, "touch", 100, 100));
  s.pointeur(ev("move", 1, "pen", 30, 10));
  s.pointeur(ev("up", 1, "pen", 30, 10));
  assert.equal(j.ajouts.length, 1);
  assert.equal(j.ajouts[0][0].chemin[0][0], 10);
  assert.deepEqual(j.vues, []);
});

test("démo : un trait qui sort du plateau n'ajoute rien et le dit", () => {
  const { s, j } = creer();
  s.activerDemo(true);
  trait(s, "pen", [[10, 10], [400, 10]]);
  assert.equal(j.ajouts.length, 0);
  assert.match(s.message, /outside the table/);
  assert.equal(s.brouillon, null);
});

test("démo : un tracé annulé n'ajoute rien", () => {
  const { s, j } = creer();
  s.activerDemo(true);
  s.pointeur(ev("down", 1, "pen", 10, 10));
  s.pointeur(ev("move", 1, "pen", 20, 10));
  s.pointeur(ev("cancel", 1, "pen", 20, 10));
  assert.equal(j.ajouts.length, 0);
});

test("sortie de démo : retour à Sélectionner / Naviguer", () => {
  const { s } = creer();
  s.activerDemo(true);
  s.activerDemo(false);
  assert.equal(s.demo, false);
  assert.equal(s.outil, "selection");
  assert.equal(s.mode, "naviguer");
});

const clic = (s, type, u, v, id = 1) => { s.pointeur(ev("down", id, type, u, v)); s.pointeur(ev("up", id, type, u, v)); };

test("outil Curve : chaque appui souris ajoute un point clé (coin vif), le brouillon porte un chemin", () => {
  const { s } = creer();
  s.choisirOutil("courbe");
  assert.equal(s.mode, "dessiner");
  clic(s, "mouse", 20, 20); clic(s, "mouse", 60, 80); clic(s, "mouse", 100, 20);
  assert.equal(s.brouillon.pointsCles.length, 3);
  assert.deepEqual(s.brouillon.pointsCles[1], { u: 60, v: 80, rayon_mm: 0 });
  assert.ok(s.brouillon.points.length > 3);
  assert.equal(s.texteBandeau(), "Curve in progress · 3 points");
});
test("outil Curve : un doigt navigue, il n'ajoute aucun point", () => {
  const { s } = creer();
  s.choisirOutil("courbe");
  clic(s, "touch", 20, 20);
  assert.equal(s.brouillon, null);
});
test("outil Curve : fermer exige 3 points, retirer le dernier point", () => {
  const { s } = creer();
  s.choisirOutil("courbe");
  clic(s, "mouse", 20, 20); clic(s, "mouse", 60, 80);
  s.fermerBrouillon(true);
  assert.equal(s.brouillon.ferme, false);
  clic(s, "mouse", 100, 20);
  s.fermerBrouillon(true);
  assert.equal(s.brouillon.ferme, true);
  s.retirerDernierPointBrouillon();
  assert.equal(s.brouillon.pointsCles.length, 2);
  assert.equal(s.brouillon.ferme, false);
});
test("outil Curve : valider avec un seul point est refusé", () => {
  const { s } = creer();
  s.choisirOutil("courbe");
  clic(s, "mouse", 20, 20);
  assert.deepEqual(s.validerBrouillon(), { ok: false, message: "A curve needs at least 2 points" });
});
test("outil Curve : valider donne un cordon courbe avec ses params", () => {
  const { s } = creer();
  s.choisirOutil("courbe");
  clic(s, "mouse", 20, 20); clic(s, "mouse", 60, 80); clic(s, "mouse", 100, 20);
  s.fermerBrouillon(true);
  const r = s.validerBrouillon();
  assert.equal(r.ok, true);
  assert.equal(r.elements[0].forme, "courbe");
  assert.equal(r.elements[0].params.ferme, true);
  assert.equal(r.elements[0].params.points_cles.length, 3);
  assert.equal(s.brouillon, null);
});
test("outil Curve : indisponible en mode démo, raccourci U", () => {
  const { s } = creer();
  s.activerDemo(true);
  s.choisirOutil("courbe");
  assert.equal(s.outil, "libre");
  assert.equal(outilDepuisTouche({ code: "KeyU" }), "courbe");
});

test("poignée : un appui sans glisser sur un point clé le choisit (onPointCle), un glissé non", () => {
  const j = { basc: [], poig: [] };
  const s = creerSaisie({ plateau, onPointCle: (id, i) => j.basc.push([id, i]), onPoignee: (id, i, u, v) => j.poig.push([id, i, u, v]) });
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e1#2" }));
  s.pointeur(ev("up", 1, "mouse", 10, 10, { cible: "e1#2" }));
  assert.deepEqual(j.basc, [["e1", 2]]);
  s.pointeur(ev("down", 2, "mouse", 10, 10, { cible: "e1#2" }));
  s.pointeur(ev("move", 2, "mouse", 40, 40, { cible: "e1#2", px: 40, py: 40 }));
  s.pointeur(ev("up", 2, "mouse", 40, 40, { cible: "e1#2", px: 40, py: 40 }));
  assert.deepEqual(j.basc, [["e1", 2]]);
  assert.deepEqual(j.poig.at(-1), ["e1", 2, 40, 40]);
});
test("poignée de rayon : la clé « r1 » reste une chaîne et ne choisit pas de point", () => {
  const j = { basc: [], poig: [] };
  const s = creerSaisie({ plateau, onPointCle: (id, i) => j.basc.push([id, i]), onPoignee: (id, i, u, v) => j.poig.push([id, i, u, v]) });
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e1#r1" }));
  s.pointeur(ev("move", 1, "mouse", 30, 30, { cible: "e1#r1", px: 30, py: 30 }));
  s.pointeur(ev("up", 1, "mouse", 30, 30, { cible: "e1#r1", px: 30, py: 30 }));
  assert.deepEqual(j.poig.at(-1), ["e1", "r1", 30, 30]);
  assert.deepEqual(j.basc, []);
});
test("outil de tracé actif : un appui sur une poignée (hors brouillon) la saisit au lieu d'ajouter un point", () => {
  const j = { poig: [] };
  const s = creerSaisie({ plateau, onPoignee: (id, i, u, v) => j.poig.push([id, i, u, v]) });
  s.choisirOutil("courbe");
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e1#1" }));
  s.pointeur(ev("move", 1, "mouse", 20, 20, { cible: "e1#1", px: 20, py: 20 }));
  s.pointeur(ev("up", 1, "mouse", 20, 20, { cible: "e1#1", px: 20, py: 20 }));
  assert.equal(s.brouillon, null);
  assert.deepEqual(j.poig.at(-1), ["e1", 1, 20, 20]);
  clic(s, "mouse", 50, 50);                        // pas de poignée : un point clé s'ajoute
  s.pointeur(ev("down", 2, "mouse", 10, 10, { cible: "e1#1" }));     // brouillon en cours : cela ajoute un point
  s.pointeur(ev("up", 2, "mouse", 10, 10, { cible: "e1#1" }));
  assert.equal(s.brouillon.pointsCles.length, 2);
});

test("peinture (bouton Paint) : la souris peint l'élément sélectionné sans changer la sélection ; un doigt ne peint pas", () => {
  const j = { peintures: [], selections: [], deplacements: [] };
  const s = creerSaisie({ plateau, onPeindre: (m) => j.peintures.push(m), onSelection: (id) => j.selections.push(id), onDeplacer: (...a) => j.deplacements.push(a) });
  s.selection = "e3"; s.peinture = true;
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e5", mm: 0.4 }));
  s.pointeur(ev("move", 1, "mouse", 20, 10, { mm: 0.4, px: 20 }));
  s.pointeur(ev("up", 1, "mouse", 20, 10, { mm: 0.4, px: 20 }));
  assert.deepEqual(j.peintures.map((m) => [m.phase, m.id]), [["down", "e3"], ["move", "e3"], ["up", "e3"]]);
  assert.deepEqual(j.selections, []);
  assert.deepEqual(j.deplacements, []);
  s.pointeur(ev("down", 2, "touch", 10, 10, { cible: "e3" }));
  s.pointeur(ev("up", 2, "touch", 10, 10, { cible: "e3" }));
  assert.equal(j.peintures.length, 3);
});
test("peinture : sans sélection rien n'est peint ; choisir un outil coupe la peinture ; indisponible en démo", () => {
  const j = { peintures: [] };
  const s = creerSaisie({ plateau, onPeindre: (m) => j.peintures.push(m) });
  s.peinture = true;
  s.pointeur(ev("down", 1, "mouse", 10, 10));
  s.pointeur(ev("up", 1, "mouse", 10, 10));
  assert.equal(j.peintures.length, 0);
  s.choisirOutil("ligne");
  assert.equal(s.peinture, false);
  const d = creerSaisie({ plateau, onPeindre: (m) => j.peintures.push(m) });
  d.activerDemo(true); d.selection = "e1"; d.peinture = true;
  d.pointeur(ev("down", 1, "mouse", 10, 10));
  assert.equal(j.peintures.length, 0);
});
test("outils Flow brush et Height retirés : B et H ne choisissent rien", () => {
  assert.equal(outilDepuisTouche({ code: "KeyB" }), null);
  assert.equal(outilDepuisTouche({ code: "KeyH" }), null);
  const s = creerSaisie({ plateau });
  s.choisirOutil("pinceau"); assert.equal(s.outil, "selection");
  s.choisirOutil("hauteur"); assert.equal(s.outil, "selection");
});

test("glisser un élément ou une poignée appelle onGeste debut puis fin (une seule étape d'annulation)", () => {
  const gestes = [];
  const s = creerSaisie({ plateau, onGeste: (g) => gestes.push(g) });
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e1" }));
  s.pointeur(ev("move", 1, "mouse", 40, 40, { px: 40, py: 40, du: 30, dv: 30 }));
  s.pointeur(ev("up", 1, "mouse", 40, 40));
  s.pointeur(ev("down", 2, "mouse", 10, 10, { cible: "e1#r0" }));
  s.pointeur(ev("up", 2, "mouse", 10, 10));
  assert.deepEqual(gestes, ["debut", "fin", "debut", "fin"]);
});
test("un pincement qui commence sur un élément termine le geste (pas d'étape d'annulation bloquée ouverte)", () => {
  const gestes = [];
  const s = creerSaisie({ plateau, onGeste: (g) => gestes.push(g) });
  s.pointeur(ev("down", 1, "touch", 10, 10, { cible: "e1" }));
  s.pointeur(ev("down", 2, "touch", 50, 50));
  s.pointeur(ev("up", 1, "touch", 10, 10)); s.pointeur(ev("up", 2, "touch", 50, 50));
  assert.deepEqual(gestes, ["debut", "fin"]);
});

test("bouton du milieu : déplace toujours la vue, ne dessine pas, ne peint pas, ne déplace aucun élément", () => {
  const j = { vues: [], selections: [], deplacements: [], poignees: [], peintures: [] };
  const s = creerSaisie({ plateau, onVue: (v) => j.vues.push(v), onSelection: (id) => j.selections.push(id),
    onDeplacer: (...a) => j.deplacements.push(a), onPoignee: (...a) => j.poignees.push(a), onPeindre: (m) => j.peintures.push(m) });
  const glisser = (cible) => {
    s.pointeur(ev("down", 1, "mouse", 100, 100, { px: 100, py: 100, bouton: 1, cible }));
    s.pointeur(ev("move", 1, "mouse", 108, 100, { du: 8, dv: 0, px: 108, py: 100, cible }));
    s.pointeur(ev("up", 1, "mouse", 108, 100, { px: 108, py: 100, cible }));
  };
  glisser("e2"); glisser("e2#0");
  s.choisirOutil("libre"); glisser(null);
  assert.equal(s.brouillon, null);
  assert.deepEqual([j.selections, j.deplacements, j.poignees, j.peintures], [[], [], [], []]);
  assert.equal(j.vues.length, 3);
});

// ---- Outil Texte : appuyer pose le texte (coin haut-gauche), glisser le déplace, « Confirm path » crée les éléments.
test("Texte : T choisit l'outil, appuyer-glisser place le message, valider crée un cordon par trait", () => {
  const { s } = creer();
  assert.equal(outilDepuisTouche({ code: "KeyT" }), "texte");
  s.choisirOutil("texte");
  s.reglerTexte({ message: "Hi", hauteur_mm: 20 });
  assert.equal(s.brouillon, null);                               // rien tant qu'on n'a pas touché le plateau
  trait(s, "mouse", [[10, 10], [30, 40]]);
  assert.deepEqual(s.brouillon.origine, [30, 40]);
  assert.ok(s.brouillon.traits.length === 4 && s.brouillon.traits[0][0][1] >= 40);
  assert.match(s.texteBandeau(), /^Text “HI” · \d+ × 20 mm/);
  s.reglerTexte({ hauteur_mm: 10 });                             // le brouillon suit les réglages
  assert.ok(Math.max(...s.brouillon.traits.flat().map((p) => p[1])) <= 50 + 1e-9);
  const r = s.validerBrouillon();
  assert.equal(r.ok, true);
  assert.equal(r.elements.length, 4);
  assert.deepEqual(r.elements[0].params.texte, { message: "HI", lettre: "H" });
  assert.equal(r.texte, true);
});

test("Texte : message vide ou hors du plateau refusé, caractères inconnus signalés", () => {
  const { s } = creer();
  s.choisirOutil("texte");
  trait(s, "mouse", [[10, 10], [10, 10]]);
  assert.match(s.validerBrouillon().message, /Type a message/);
  s.reglerTexte({ message: "LONG MESSAGE", hauteur_mm: 60 });
  s.pointeur(ev("down", 2, "mouse", 300, 10)); s.pointeur(ev("up", 2, "mouse", 300, 10));
  assert.match(s.validerBrouillon().message, /outside the table/);
  s.reglerTexte({ message: "A#B", hauteur_mm: 10 });
  assert.match(s.message, /cannot be written: #/);
});

// ---- Déplacement d'un groupe (2026-12-09) : glisser un élément déjà sélectionné avec d'autres garde le groupe
function creerAvecGroupe(groupe) {
  const j = { selections: [], deplacements: [], gestes: [] };
  const s = creerSaisie({ plateau, estDansGroupe: (id) => groupe.includes(id), onSelection: (id) => j.selections.push(id),
    onDeplacer: (...a) => j.deplacements.push(a), onGeste: (g) => j.gestes.push(g) });
  return { s, j };
}

test("glisser un élément du groupe : le groupe reste sélectionné et se déplace, en un seul geste", () => {
  const { s, j } = creerAvecGroupe(["e1", "e2"]);
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e2", px: 10, py: 10 }));
  s.pointeur(ev("move", 1, "mouse", 30, 10, { du: 20, dv: 0, px: 30, py: 10 }));
  s.pointeur(ev("up", 1, "mouse", 30, 10, { px: 30, py: 10 }));
  assert.deepEqual(j.selections, []);
  assert.deepEqual(j.deplacements, [["e2", 20, 0]]);
  assert.deepEqual(j.gestes, ["debut", "fin"]);
});

test("clic bref sur un élément du groupe : lui seul est sélectionné", () => {
  const { s, j } = creerAvecGroupe(["e1", "e2"]);
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e2", px: 10, py: 10 }));
  s.pointeur(ev("up", 1, "mouse", 10, 10, { px: 10, py: 10 }));
  assert.deepEqual(j.selections, ["e2"]);
  assert.deepEqual(j.deplacements, []);
});

test("appui hors du groupe : l'élément touché est sélectionné seul, comme avant", () => {
  const { s, j } = creerAvecGroupe(["e1", "e2"]);
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e3", px: 10, py: 10 }));
  assert.deepEqual(j.selections, ["e3"]);
});

test("geste annulé sur un élément du groupe : la sélection ne change pas", () => {
  const { s, j } = creerAvecGroupe(["e1", "e2"]);
  s.pointeur(ev("down", 1, "mouse", 10, 10, { cible: "e1", px: 10, py: 10 }));
  s.pointeur(ev("cancel", 1, "mouse", 10, 10, { px: 10, py: 10 }));
  assert.deepEqual(j.selections, []);
});
