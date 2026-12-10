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
  p.modifierRecette({ vitesse_mm_s: 5000, materiau: "Silicone A", hauteur_deplacement_mm: -2 });
  const r = p.etat().recette;
  assert.equal(r.vitesse_mm_s, 100); assert.equal(r.materiau, "Silicone A"); assert.equal(r.hauteur_deplacement_mm, 0.5);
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
  p.charger({ id: "a", recette: recetteInitiale(null), elements: [{ id: "e1", type: "point", x: 5, y: 5, debit_v: null, duree_s: null, hauteur_mm: null }] });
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

const cle = (u, v, type = "lisse", rayon_mm = 0) => ({ u, v, type, rayon_mm });
const courbe = (pts = [cle(10, 10), cle(50, 50), cle(90, 10)], ferme = false) => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([{ type: "cordon", forme: "courbe", chemin: [[10, 10], [90, 10]], params: { points_cles: pts, ferme } }]);
  return p;
};
const el1 = (p) => p.etat().elements[0];

test("courbe ajoutée : le chemin est dérivé des points clés", () => {
  const p = courbe();
  assert.deepEqual(el1(p).chemin[0], [10, 10]);
  assert.deepEqual(el1(p).chemin[el1(p).chemin.length - 1], [90, 10]);
});
test("courbe : deplacer translate points clés ET chemin, puis une retouche ne la fait pas sauter", () => {
  const p = courbe();
  p.deplacer("e1", 5, 7, plateau);
  assert.deepEqual(el1(p).params.points_cles[0], { u: 15, v: 17, rayon_mm: 0 });     // type d'origine retiré à l'ajout
  p.reglerPointCle("e1", 1, { rayon_mm: 3 });
  assert.deepEqual(el1(p).chemin[0], [15, 17]);
});
test("courbe : deplacerPoignee déplace le point clé, borné au plateau", () => {
  const p = courbe();
  p.deplacerPoignee("e1", 1, 60, 70, plateau);
  assert.deepEqual([el1(p).params.points_cles[1].u, el1(p).params.points_cles[1].v], [60, 70]);
  p.deplacerPoignee("e1", 1, 9999, -5, plateau);
  assert.deepEqual([el1(p).params.points_cles[1].u, el1(p).params.points_cles[1].v], [320, 0]);
});
test("courbe : rayon borné au plafond géométrique (50 % du segment voisin), plus de type", () => {
  const p = courbe();
  p.reglerPointCle("e1", 1, { type: "coin", rayon_mm: 9999 });
  assert.equal("type" in el1(p).params.points_cles[1], false);
  assert.equal(el1(p).params.points_cles[1].rayon_mm, Math.floor(0.5 * Math.hypot(40, 40) * 10) / 10);   // plafond arrondi au dixième inférieur
  p.reglerPointCle("e1", 1, { rayon_mm: -4 });
  assert.equal(el1(p).params.points_cles[1].rayon_mm, 0);
});
test("courbe : supprimer sous 2 points refusé", () => {
  const p = courbe([cle(0, 0), cle(10, 0)]);
  p.supprimerPointCle("e1", 0);
  assert.equal(el1(p).params.points_cles.length, 2);
  const q = courbe();
  q.supprimerPointCle("e1", 1);
  assert.equal(el1(q).params.points_cles.length, 2);
});
test("courbe : fermer exige 3 points", () => {
  const p = courbe([cle(0, 0), cle(10, 0)]);
  p.fermerCourbe("e1", true);
  assert.equal(el1(p).params.ferme, false);
  const q = courbe();
  q.fermerCourbe("e1", true);
  assert.equal(el1(q).params.ferme, true);
  const ch = el1(q).chemin;
  assert.ok(Math.hypot(ch[0][0] - ch[ch.length - 1][0], ch[0][1] - ch[ch.length - 1][1]) < 1e-9);
});
test("courbe : insérer un point au milieu du tronçon ; impossible après le dernier d'une courbe ouverte", () => {
  const p = courbe([cle(0, 0), cle(20, 0), cle(40, 0)]);
  p.insererPointCle("e1", 0);
  const pts = el1(p).params.points_cles;
  assert.equal(pts.length, 4);
  assert.deepEqual([pts[1].u, pts[1].v], [10, 0]);
  p.insererPointCle("e1", 3);
  assert.equal(el1(p).params.points_cles.length, 4);
  p.fermerCourbe("e1", true);
  p.insererPointCle("e1", 3);
  assert.equal(el1(p).params.points_cles.length, 5);
});
test("courbe : aller-retour JSON (recette) sans perte", () => {
  const p = courbe([cle(0, 0), cle(10, 10, "coin", 3), cle(20, 0)], true);
  const copie = JSON.parse(JSON.stringify({ recette: p.etat().recette, elements: p.etat().elements }));
  const q = creerProjet(recetteInitiale(null));
  q.charger(copie);
  assert.deepEqual(q.etat().elements, p.etat().elements);
  assert.equal(q.instantane(), JSON.stringify({ recette: copie.recette, elements: copie.elements }));
});
test("sinusoïde : amplitude bornée à 100, périodes entières 1 à 50, départ suit le déplacement", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([{ type: "cordon", forme: "sinusoide", chemin: [[0, 0], [100, 0]], params: { longueur: 100, amplitude: 10, periodes: 4 } }]);
  p.reglerSinusoide("e1", { amplitude: 200, periodes: 2.7 });
  assert.equal(el1(p).params.amplitude, 100);
  assert.equal(el1(p).params.periodes, 3);
  p.reglerSinusoide("e1", { amplitude: 5 });          // petite amplitude : le déplacement n'est pas bridé par le bord du plateau
  p.deplacer("e1", 20, 30, plateau);
  p.reglerSinusoide("e1", { amplitude: 6 });
  assert.deepEqual(el1(p).chemin[0], [20, 30]);
  const d = el1(p).chemin[el1(p).chemin.length - 1];
  assert.ok(Math.abs(d[0] - 120) < 1e-6 && Math.abs(d[1] - 30) < 1e-6);
});
test("opérations de courbe/sinusoïde sur une ligne : élément inchangé", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([{ type: "cordon", forme: "ligne", chemin: [[0, 0], [100, 0]], params: { longueur: 100 } }]);
  const avant = JSON.stringify(el1(p));
  p.reglerPointCle("e1", 0, { rayon_mm: 3 }); p.fermerCourbe("e1", true); p.supprimerPointCle("e1", 0);
  p.insererPointCle("e1", 0); p.reglerSinusoide("e1", { amplitude: 9 });
  assert.equal(JSON.stringify(el1(p)), avant);
});

const carre = () => {
  const p = creerProjet(recetteInitiale(null));
  const k = [[50, 50], [150, 50], [150, 150], [50, 150]].map(([u, v]) => cle(u, v, "coin", 0));
  p.ajouter([{ type: "cordon", forme: "courbe", chemin: [[0, 0], [1, 1]], params: { points_cles: k, ferme: true } }]);
  return p;
};
test("coin : tirer la poignée de rayon règle le rayon sans bouger les points", () => {
  const p = carre();
  p.deplacerPoignee("e1", "r0", 50 + 10, 50 + 10, plateau, 0.5);
  const k = el1(p).params.points_cles;
  assert.ok(k[0].rayon_mm > 0);
  assert.deepEqual([k[0].u, k[0].v], [50, 50]);
  assert.equal(k[1].rayon_mm, 0);
  const avant = k[0].rayon_mm;
  p.deplacerPoignee("e1", "r0", 50 + 20, 50 + 20, plateau, 0.5);
  assert.ok(el1(p).params.points_cles[0].rayon_mm > avant);
});
test("sinusoïde : tirer la poignée de période à (50, 0) donne 2 périodes sans bouger les extrémités", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([{ type: "cordon", forme: "sinusoide", chemin: [[0, 0], [100, 0]], params: { longueur: 100, amplitude: 10, periodes: 4 } }]);
  p.deplacerPoignee("e1", "p", 50, 0, plateau);
  assert.equal(el1(p).params.periodes, 2);
  assert.deepEqual(el1(p).chemin[0], [0, 0]);
  const d = el1(p).chemin[el1(p).chemin.length - 1];
  assert.ok(Math.abs(d[0] - 100) < 1e-6 && Math.abs(d[1]) < 1e-6);
});
test("sinusoïde : tirer la poignée d'amplitude règle l'amplitude", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([{ type: "cordon", forme: "sinusoide", chemin: [[0, 20], [100, 20]], params: { longueur: 100, amplitude: 10, periodes: 4 } }]);
  p.deplacerPoignee("e1", "a", 6, 50, plateau);
  assert.equal(el1(p).params.amplitude, 30);
});

test("point : tirer la poignée de durée donne une durée propre au point", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([pt(100, 100)]);
  p.deplacerPoignee("e1", "d", 100 + 6 + 30 * 2, 100, plateau);
  assert.ok(Math.abs(p.etat().elements[0].duree_s - 4) < 0.051);
});

import { tensionA } from "../js/pages/atelier/profils.js";
const PINC = { v: 3, tailleMm: 10, durete: 1, force: 1, gomme: false };
const cordon100 = () => { const p = creerProjet({ ...recetteInitiale(null), debit_v: 5 }); p.ajouter([{ type: "cordon", forme: "libre", chemin: [[0, 0], [100, 0]], params: {} }]); return p; };

test("pinceau : un trait fait passer le profil en « peinture » sans toucher au chemin", () => {
  const p = cordon100();
  const chemin = JSON.stringify(el1(p).chemin);
  p.debutTrait("e1", PINC);
  p.poserTrait("e1", 50, 2, 0.5);
  p.finTrait();
  assert.equal(el1(p).profil.type, "peinture");
  assert.equal(JSON.stringify(el1(p).chemin), chemin);
  assert.ok(Math.abs(tensionA(el1(p).profil, 0.5, 100) - 3) < 1e-6);
  assert.ok(Math.abs(tensionA(el1(p).profil, 0.9, 100) - 5) < 1e-6);
});
test("pinceau : en glissant, les gouttes sont interpolées (pas de trous)", () => {
  const p = cordon100();
  p.debutTrait("e1", PINC);
  p.poserTrait("e1", 20, 0, 0.5);
  p.poserTrait("e1", 80, 0, 0.5);
  p.finTrait();
  for (const f of [0.2, 0.35, 0.5, 0.65, 0.8]) assert.ok(Math.abs(tensionA(el1(p).profil, f, 100) - 3) < 1e-6, `f=${f}`);
  assert.ok(Math.abs(tensionA(el1(p).profil, 0.1, 100) - 5) < 1e-6);
});
test("pinceau : un pointeur trop loin du cordon ne peint pas et casse la continuité du trait", () => {
  const p = cordon100();
  p.debutTrait("e1", PINC);
  p.poserTrait("e1", 20, 0, 0.5);
  p.poserTrait("e1", 60, 500, 0.5);           // très loin : ignoré
  p.poserTrait("e1", 80, 0, 0.5);
  p.finTrait();
  assert.ok(Math.abs(tensionA(el1(p).profil, 0.5, 100) - 5) < 1e-6);      // pas de pont entre 20 et 80
  assert.ok(Math.abs(tensionA(el1(p).profil, 0.8, 100) - 3) < 1e-6);
});
test("pinceau : gomme = débit de base ; annuler restaure le profil d'avant, un trait = une étape", () => {
  const p = cordon100();
  p.debutTrait("e1", PINC); p.poserTrait("e1", 40, 0, 0.5); p.poserTrait("e1", 50, 0, 0.5); p.finTrait();
  p.debutTrait("e1", { ...PINC, gomme: true }); p.poserTrait("e1", 50, 0, 0.5); p.finTrait();
  assert.ok(Math.abs(tensionA(el1(p).profil, 0.5, 100) - 5) < 1e-6);
  p.annuler();
  assert.ok(Math.abs(tensionA(el1(p).profil, 0.5, 100) - 3) < 1e-6);
  p.annuler();
  assert.equal(el1(p).profil, null);
  p.annuler();                                          // l'ajout du cordon est annulé à son tour
  assert.equal(p.etat().elements.length, 0);
  assert.equal(p.annuler(), false);                     // pile vide : sans effet
});
test("pinceau : sur un élément qui n'est pas un cordon, rien ne se passe", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([pt(10, 10)]);
  p.debutTrait("e1", PINC); p.poserTrait("e1", 10, 10, 0.5); p.finTrait();
  assert.equal(p.etat().elements[0].profil, undefined);
});

const ligne100 = () => { const p = creerProjet(recetteInitiale(null)); p.ajouter([{ type: "cordon", forme: "ligne", chemin: [[0, 0], [100, 0]], params: { longueur: 100 } }]); return p; };

test("Z : marquer sur une ligne crée profil_h, remarquer au même endroit remplace, effacer le dernier le supprime", () => {
  const p = ligne100();
  p.marquerZ("e1", { f: 0.5 }, 30);
  assert.deepEqual(el1(p).profil_h, { reperes: [[0.5, 30]] });
  p.marquerZ("e1", { f: 0.501 }, 32);
  assert.deepEqual(el1(p).profil_h, { reperes: [[0.5, 32]] });
  p.marquerZ("e1", { f: 0.1 }, 20);
  assert.deepEqual(el1(p).profil_h.reperes.map((r) => r[0]), [0.1, 0.5]);
  p.effacerZ("e1", { i: 0 }); p.effacerZ("e1", { i: 0 });
  assert.equal(el1(p).profil_h, null);
});
test("Z : sur une courbe le Z est sur le point clé et le suit quand on le déplace ; supprimer un autre point ne le décale pas", () => {
  const p = courbe([cle(10, 10), cle(50, 50), cle(90, 10)]);
  p.marquerZ("e1", { index: 1 }, 33);
  assert.equal(el1(p).params.points_cles[1].h_mm, 33);
  p.deplacerPoignee("e1", 1, 60, 70, plateau);
  assert.equal(el1(p).params.points_cles[1].h_mm, 33);
  p.supprimerPointCle("e1", 0);
  assert.equal(el1(p).params.points_cles[0].h_mm, 33);
  p.effacerZ("e1", { index: 0 });
  assert.equal(el1(p).params.points_cles[0].h_mm, undefined);
});
test("Z : marquerZ sur un point, un Z ≤ 0 ou illisible est refusé (élément inchangé)", () => {
  const p = ligne100();
  p.marquerZ("e1", { f: 0.5 }, NaN);
  assert.equal(el1(p).profil_h, undefined);
});

test("charger migre les courbes : plus de type, rayons ramenés au plafond, chemin régénéré", () => {
  const p = creerProjet(recetteInitiale(null));
  const k = [{ u: 0, v: 0, type: "lisse", rayon_mm: 0 }, { u: 10, v: 0, type: "coin", rayon_mm: 113.6 }, { u: 10, v: 10, type: "lisse", rayon_mm: 0, h_mm: 30 }, { u: 0, v: 10, type: "coin", rayon_mm: 0 }];
  p.charger({ recette: recetteInitiale(null), elements: [{ id: "e1", type: "cordon", forme: "courbe", chemin: [[0, 0], [1, 1]], params: { points_cles: k, ferme: true } }] });
  const pts = el1(p).params.points_cles;
  assert.ok(pts.every((q) => !("type" in q)));
  assert.ok(Math.abs(pts[1].rayon_mm - 5) < 1e-6);
  assert.equal(pts[2].h_mm, 30);
  assert.ok(el1(p).chemin.length > 10);
});

// ---- Rectangle : un seul rayon pour les 4 coins (2026-12-01).
import { estRectangle } from "../js/pages/atelier/projet.js";
import { formeDepuisGeste } from "../js/pages/atelier/formes.js";
const rectangle = (p1 = [40, 20]) => {
  const p = creerProjet(recetteInitiale(null));
  const f = formeDepuisGeste("rectangle", [0, 0], p1);
  p.ajouter([{ type: "cordon", forme: f.forme, chemin: f.chemin, params: f.params }]);
  return p;
};
const rayons = (p) => el1(p).params.points_cles.map((k) => k.rayon_mm);

test("rayon d'un coin de rectangle = les 4", () => {
  const p = rectangle();
  assert.equal(estRectangle(el1(p)), true);
  p.reglerPointCle("e1", 2, { rayon_mm: 6 });
  assert.deepEqual(rayons(p), [6, 6, 6, 6]);
});
test("poignée de rayon de rectangle = les 4", () => {
  const p = rectangle();
  p.deplacerPoignee("e1", "r0", 8, 8, plateau, 0.5);
  const r = rayons(p);
  assert.ok(r[0] > 0);
  assert.ok(r.every((x) => x === r[0]));
});
test("rayon commun borné au plus petit plafond", () => {
  const p = rectangle([40, 6]);
  p.reglerPointCle("e1", 0, { rayon_mm: 50 });
  for (const x of rayons(p)) assert.ok(Math.abs(x - 3) < 1e-9, `rayon ${x}`);
});
test("rectangle déplacé perd son modèle (sommet seul, insertion, suppression)", () => {
  const a = rectangle(); a.deplacerPoignee("e1", 1, 50, 0, plateau);
  assert.equal(estRectangle(el1(a)), false);
  const b = rectangle(); b.insererPointCle("e1", 0);
  assert.equal(estRectangle(el1(b)), false);
  const c = rectangle(); c.supprimerPointCle("e1", 0);
  assert.equal(estRectangle(el1(c)), false);
  a.reglerPointCle("e1", 2, { rayon_mm: 3 });
  assert.deepEqual(rayons(a).map((x) => x > 0), [false, false, true, false]);
});
test("déplacer tout le rectangle garde son modèle", () => {
  const p = rectangle(); p.deplacer("e1", 5, 5, plateau);
  assert.equal(estRectangle(el1(p)), true);
});

// ---- Annuler / rétablir global (2026-12-01).
test("annuler un ajout puis rétablir", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([pt(1, 1)]);
  assert.equal(p.peutAnnuler(), true);
  assert.equal(p.annuler(), true);
  assert.equal(p.etat().elements.length, 0);
  assert.equal(p.etat().selection, null);
  assert.equal(p.retablir(), true);
  assert.deepEqual(ids(p), ["e1"]);
  assert.equal(p.peutRetablir(), false);
});
test("annuler une suppression ; tout effacer (Clear) annulable", () => {
  const p = trois();
  p.supprimer("e2"); p.annuler();
  assert.deepEqual(ids(p), ["e1", "e2", "e3"]);
  p.nouveau(p.etat().recette, { annulable: true });
  assert.equal(p.etat().elements.length, 0);
  p.annuler();
  assert.deepEqual(ids(p), ["e1", "e2", "e3"]);
  p.nouveau(p.etat().recette);                         // nouveau projet ordinaire : historique vidé
  assert.equal(p.peutAnnuler(), false);
});
test("un glisser = une étape", () => {
  const p = trois();
  p.debutGeste();
  for (let i = 0; i < 10; i++) p.deplacer("e1", 1, 1, plateau);
  p.finGeste();
  assert.deepEqual([el1(p).x, el1(p).y], [20, 20]);
  p.annuler();
  assert.deepEqual([el1(p).x, el1(p).y], [10, 10]);
  assert.deepEqual(ids(p), ["e1", "e2", "e3"]);
});
test("un geste sans changement ne crée pas d'étape", () => {
  const p = creerProjet(recetteInitiale(null));
  p.debutGeste(); p.finGeste();
  assert.equal(p.peutAnnuler(), false);
});
test("sélection seule ne crée pas d'étape ; la sélection est gardée si l'élément existe encore", () => {
  const p = creerProjet(recetteInitiale(null));
  p.selectionner("x");
  assert.equal(p.peutAnnuler(), false);
  const q = trois();
  q.modifierElement("e2", { debit_v: 4 });
  q.selectionner("e2");
  q.annuler();
  assert.equal(q.etat().selection, "e2");
});
test("un nouveau changement vide « rétablir » ; pile limitée à 50 ; charger vide l'historique", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([pt(1, 1)]); p.annuler(); p.ajouter([pt(2, 2)]);
  assert.equal(p.peutRetablir(), false);
  const q = creerProjet(recetteInitiale(null));
  for (let i = 0; i < 60; i++) q.ajouter([pt(i, i)]);
  let n = 0; while (q.annuler()) n++;
  assert.equal(n, 50);
  assert.equal(q.etat().elements.length, 10);
  q.charger({ recette: recetteInitiale(null), elements: [] });
  assert.equal(q.peutAnnuler(), false);
});
test("modifier la recette est annulable", () => {
  const p = creerProjet(recetteInitiale(null));
  const avant = p.etat().recette.vitesse_mm_s;
  p.modifierRecette({ vitesse_mm_s: avant + 5 });
  p.annuler();
  assert.equal(p.etat().recette.vitesse_mm_s, avant);
});

// ---- Panneau élément (2026-12-01) : nom de l'élément, « Clear heights » en une étape.
import { nomElement } from "../js/pages/atelier/modele.js";
test("nomElement : Dot, Rectangle, Curve, Line, Freehand bead…", () => {
  const p = trois();
  assert.equal(nomElement(el1(p)), "Dot");
  assert.equal(nomElement(el1(rectangle())), "Rectangle");
  assert.equal(nomElement(el1(courbe())), "Curve");
  assert.equal(nomElement(el1(ligne100())), "Line");
});
test("effacerHauteurs : courbe, cordon et point reviennent au Z de la recette, en une seule étape", () => {
  const r = rectangle();
  r.marquerZ("e1", { index: 0 }, 40); r.marquerZ("e1", { index: 2 }, 41);
  r.effacerHauteurs("e1");
  assert.ok(el1(r).params.points_cles.every((k) => !("h_mm" in k)));
  r.annuler();
  assert.equal(el1(r).params.points_cles[2].h_mm, 41);
  const l = ligne100(); l.marquerZ("e1", { f: 0 }, 40); l.marquerZ("e1", { f: 1 }, 42);
  l.effacerHauteurs("e1");
  assert.equal(el1(l).profil_h, null);
  const d = trois(); d.modifierElement("e1", { hauteur_mm: 30 });
  d.effacerHauteurs("e1");
  assert.equal(el1(d).hauteur_mm, null);
});
test("modifierRecette automatique (Z repris du Bench) : pas d'étape d'annulation", () => {
  const p = creerProjet(recetteInitiale(null));
  p.modifierRecette({ hauteur_mm: 44 }, { historique: false });
  assert.equal(p.etat().recette.hauteur_mm, 44);
  assert.equal(p.peutAnnuler(), false);
});
test("Ctrl+Z ne défait pas un Z repris automatiquement du Bench", () => {
  const p = creerProjet(recetteInitiale(null));
  p.modifierRecette({ hauteur_mm: 10 }, { historique: false });
  p.ajouter([pt(1, 1)]);
  p.modifierRecette({ hauteur_mm: 12 }, { historique: false });     // recalibration dans le Bench
  p.annuler();                                                      // annule le point
  assert.equal(p.etat().elements.length, 0);
  assert.equal(p.etat().recette.hauteur_mm, 12);
  p.retablir();
  assert.equal(p.etat().recette.hauteur_mm, 12);
  p.modifierRecette({ hauteur_mm: 15 });                            // l'opérateur change lui-même : annulable
  p.annuler();
  assert.equal(p.etat().recette.hauteur_mm, 12);
});

// ---- Cercle et spirale réglables après coup (2026-12-01).
import { poigneesElement as poignees2 } from "../js/pages/atelier/modele.js";
const forme2 = (outil, p0, p1) => { const p = creerProjet(recetteInitiale(null)); const f = formeDepuisGeste(outil, p0, p1); p.ajouter([{ type: "cordon", forme: f.forme, chemin: f.chemin, params: f.params }]); return p; };
const rayonMesure = (e) => Math.max(...e.chemin.map(([u, v]) => Math.hypot(u - e.params.centre[0], v - e.params.centre[1])));

test("cercle : reglerForme change le rayon, le chemin suit, le centre reste", () => {
  const p = forme2("cercle", [100, 100], [140, 100]);
  p.reglerForme("e1", { rayon: 25 }, plateau);
  assert.equal(el1(p).params.rayon, 25);
  assert.ok(Math.abs(rayonMesure(el1(p)) - 25) < 1e-6);
  assert.deepEqual(el1(p).params.centre, [100, 100]);
});
test("spirale : reglerForme change les tours et la taille ; tours bornés 0,5 à 20 (pas de 0,5)", () => {
  const p = forme2("spirale", [100, 100], [130, 100]);
  p.reglerForme("e1", { tours: 5, rayon: 40 }, plateau);
  assert.equal(el1(p).params.tours, 5);
  assert.ok(Math.abs(rayonMesure(el1(p)) - 40) < 1e-6);
  p.reglerForme("e1", { tours: 99 }, plateau); assert.equal(el1(p).params.tours, 20);
  p.reglerForme("e1", { tours: 2.3 }, plateau); assert.equal(el1(p).params.tours, 2.5);
});
test("cercle / spirale : le rayon reste dans le plateau et au moins 1 mm", () => {
  const p = forme2("cercle", [30, 100], [50, 100]);
  p.reglerForme("e1", { rayon: 500 }, plateau);
  assert.equal(el1(p).params.rayon, 30);
  p.reglerForme("e1", { rayon: 0 }, plateau);
  assert.equal(el1(p).params.rayon, 1);
});
test("cercle : poignée de taille « R » ; la tirer fixe le rayon à la distance au centre", () => {
  const p = forme2("cercle", [100, 100], [140, 100]);
  const h = poignees2(el1(p)).find((x) => x.id === "e1#R");
  assert.ok(h); assert.ok(Math.abs(Math.hypot(h.u - 100, h.v - 100) - 40) < 1e-6);
  p.deplacerPoignee("e1", "R", 100, 160, plateau);
  assert.equal(el1(p).params.rayon, 60);
});
test("cercle déplacé : le centre suit, une retouche ne le fait pas sauter", () => {
  const p = forme2("spirale", [100, 100], [130, 100]);
  p.deplacer("e1", 10, 5, plateau);
  assert.deepEqual(el1(p).params.centre, [110, 105]);
  p.reglerForme("e1", { tours: 4 }, plateau);
  assert.deepEqual(el1(p).chemin[0].map((x) => Math.round(x)), [110, 105]);
});

// ---- Sélection multiple (2026-12-08)
test("selectionnerPlusieurs : 2 et plus = groupe sans élément ouvert ; 1 = sélection simple ; 0 = rien", () => {
  const p = trois();
  p.selectionnerPlusieurs(["e1", "e3", "inconnu"]);
  assert.deepEqual(p.etat().groupe, ["e1", "e3"]);
  assert.equal(p.etat().selection, null);
  p.selectionnerPlusieurs(["e2"]);
  assert.deepEqual(p.etat().groupe, []);
  assert.equal(p.etat().selection, "e2");
  p.selectionnerPlusieurs([]);
  assert.equal(p.etat().selection, null);
  assert.deepEqual(p.selectionnes(), []);
});

test("basculerSelection : ajoute à la sélection simple, retire du groupe", () => {
  const p = trois();
  p.selectionner("e1");
  p.basculerSelection("e2");
  assert.deepEqual(p.selectionnes(), ["e1", "e2"]);
  p.basculerSelection("e3");
  assert.deepEqual(p.selectionnes(), ["e1", "e2", "e3"]);
  p.basculerSelection("e1"); p.basculerSelection("e2");
  assert.deepEqual(p.selectionnes(), ["e3"]);
  assert.equal(p.etat().selection, "e3");
});

test("toutSelectionner puis supprimerSelection : une seule étape d'annulation remet tout", () => {
  const p = trois();
  p.toutSelectionner();
  assert.deepEqual(p.etat().groupe, ["e1", "e2", "e3"]);
  assert.equal(p.supprimerSelection(), 3);
  assert.deepEqual(ids(p), []);
  assert.deepEqual(p.selectionnes(), []);
  p.annuler();
  assert.deepEqual(ids(p), ["e1", "e2", "e3"]);
  assert.deepEqual(p.etat().groupe, []);
});

test("selectionner un seul élément vide le groupe ; supprimer un élément le retire du groupe", () => {
  const p = trois();
  p.selectionnerPlusieurs(["e1", "e2", "e3"]);
  p.supprimer("e2");
  assert.deepEqual(p.etat().groupe, ["e1", "e3"]);
  p.selectionner("e1");
  assert.deepEqual(p.etat().groupe, []);
  assert.equal(p.etat().selection, "e1");
});

test("ajouter pendant une sélection groupée : le groupe est vidé (Suppr ne retire que le nouvel élément)", () => {
  const p = trois();
  p.toutSelectionner();
  p.ajouter([pt(5, 5)]);
  assert.deepEqual(p.etat().groupe, []);
  assert.equal(p.etat().selection, "e4");
  p.supprimerSelection();
  assert.deepEqual(ids(p), ["e1", "e2", "e3"]);
});

// ---- Remplissage (2026-12-08)
import { REMPLISSAGE_DEFAUT, trousDe, parcoursRemplissage } from "../js/pages/atelier/remplissage.js";
import { sauvegarder, restaurer } from "../js/pages/atelier/memoire.js";
const rectRempli = (u0, v0, u1, v1) => ({ type: "cordon", forme: "courbe", chemin: [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [u0, v0]],
  params: { points_cles: [{ u: u0, v: v0, rayon_mm: 0 }, { u: u1, v: v0, rayon_mm: 0 }, { u: u1, v: v1, rayon_mm: 0 }, { u: u0, v: v1, rayon_mm: 0 }], ferme: true, modele: "rectangle" } });
const cercle = (cu, cv, r) => ({ type: "cordon", forme: "cercle", chemin: Array.from({ length: 65 }, (_, i) => [cu + r * Math.cos(i * Math.PI / 32), cv + r * Math.sin(i * Math.PI / 32)]), params: { rayon: r, centre: [cu, cv] } });
const ligneEl = { type: "cordon", forme: "ligne", chemin: [[0, 0], [10, 0]], params: { longueur: 10 } };

test("modifierRemplissage : valeurs par défaut, fusion, retrait ; ignoré sur une forme ouverte", () => {
  const p = creerProjet(recetteInitiale(null));
  const [r, l] = p.ajouter([rectRempli(10, 10, 50, 50), ligneEl]);
  p.modifierRemplissage(r, {});
  assert.deepEqual(p.etat().elements[0].remplissage, { ...REMPLISSAGE_DEFAUT });
  p.modifierRemplissage(r, { ecart_mm: 3 });
  assert.deepEqual(p.etat().elements[0].remplissage, { ...REMPLISSAGE_DEFAUT, ecart_mm: 3 });
  p.modifierRemplissage(l, {});
  assert.equal(p.etat().elements[1].remplissage, undefined);
  p.modifierRemplissage(r, null);
  assert.equal(p.etat().elements[0].remplissage, null);
});

test("remplirSelection : seules les formes fermées du groupe, une seule annulation", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([rectRempli(10, 10, 50, 50), cercle(100, 100, 20), ligneEl]);
  p.toutSelectionner();
  assert.equal(p.remplirSelection(true), 2);
  assert.deepEqual(p.etat().elements.map((e) => !!e.remplissage), [true, true, false]);
  p.annuler();
  assert.deepEqual(p.etat().elements.map((e) => !!e.remplissage), [false, false, false]);
});

test("trousDe : seul le cercle directement dans le grand est un trou (l'île dans le trou ne l'est pas)", () => {
  const grand = { id: "a", ...cercle(100, 100, 50) }, trou = { id: "b", ...cercle(100, 100, 20) }, ile = { id: "c", ...cercle(100, 100, 5) };
  const t = trousDe(grand, [grand, trou, ile]);
  assert.equal(t.length, 1);
  assert.equal(t[0], trou.chemin);
});

test("le remplissage suit : un trou sorti de la forme n'est plus contourné", () => {
  const p = creerProjet(recetteInitiale(null));
  const [r, c] = p.ajouter([rectRempli(10, 10, 90, 90), cercle(50, 50, 10)]);
  p.modifierRemplissage(r, {});
  const avant = parcoursRemplissage(p.etat().elements[0], p.etat().elements).passes;
  p.deplacer(c, 150, 150, plateau);
  const apres = parcoursRemplissage(p.etat().elements[0], p.etat().elements).passes;
  assert.notDeepEqual(apres, avant);
  assert.ok(apres.flat().some(([u, v]) => Math.hypot(u - 50, v - 50) < 5));      // le centre est maintenant rempli
});

test("parcoursRemplissage : vide sans remplissage (projet ancien) ou sur une forme ouverte", () => {
  assert.deepEqual(parcoursRemplissage(rectRempli(0, 0, 20, 20), []), { passes: [], erreur: null });
  assert.deepEqual(parcoursRemplissage({ ...ligneEl, remplissage: { ...REMPLISSAGE_DEFAUT } }, []), { passes: [], erreur: null });
});

test("mémoire locale : le remplissage est gardé à la sauvegarde et au rechargement", () => {
  const stock = new Map(), stockage = { setItem: (k, v) => stock.set(k, v), getItem: (k) => stock.get(k) ?? null };
  const p = creerProjet(recetteInitiale(null));
  const [r] = p.ajouter([rectRempli(10, 10, 50, 50)]);
  p.modifierRemplissage(r, { ecart_mm: 4 });
  sauvegarder(p, stockage);
  const q = creerProjet(recetteInitiale(null));
  assert.equal(restaurer(q, stockage), true);
  assert.deepEqual(q.etat().elements[0].remplissage, { ...REMPLISSAGE_DEFAUT, ecart_mm: 4 });
});

test("durée et résumé d'une forme remplie", () => {
  const p = creerProjet(recetteInitiale(null));
  const [r] = p.ajouter([rectRempli(10, 10, 50, 50)]);
  const seul = p.resumes()[0].duree_s;
  p.modifierRemplissage(r, {});
  const [res] = p.resumes();
  assert.ok(res.duree_s > seul * 3);
  assert.match(res.detail, /filled, 2 mm/);
  p.modifierRemplissage(r, { ecart_mm: 20 });
  assert.match(p.resumes()[0].detail, /too small to fill/);
});

test("trousDe : un trou rempli sans contour est signalé sans bord", () => {
  const grand = { id: "a", ...cercle(100, 100, 50) }, trou = { id: "b", ...cercle(100, 100, 20), remplissage: { ...REMPLISSAGE_DEFAUT, contour: false } };
  assert.deepEqual(trousDe(grand, [grand, trou]), [{ chemin: trou.chemin, sansBord: true }]);
});

// ---- Déplacement d'un groupe (2026-12-09)
const positions = (p) => p.etat().elements.map((e) => [e.x, e.y]);

test("déplacer un élément du groupe déplace tout le groupe, et lui seul", () => {
  const p = trois();
  p.selectionnerPlusieurs(["e1", "e2"]);
  p.deplacer("e2", 5, 7, plateau);
  assert.deepEqual(positions(p), [[15, 17], [25, 27], [30, 30]]);
  assert.deepEqual(p.etat().groupe, ["e1", "e2"]);
});

test("groupe poussé contre le bord : il s'arrête d'un bloc, les écarts sont conservés", () => {
  const p = trois();
  p.selectionnerPlusieurs(["e1", "e3"]);
  p.deplacer("e3", -500, 500, plateau);
  assert.deepEqual(positions(p), [[0, 280], [20, 20], [20, 300]]);
});

test("déplacement d'un groupe : une seule étape d'annulation pour tout le geste", () => {
  const p = trois();
  p.selectionnerPlusieurs(["e1", "e2", "e3"]);
  p.debutGeste();
  p.deplacer("e1", 1, 0, plateau); p.deplacer("e1", 1, 0, plateau);
  p.finGeste();
  assert.deepEqual(positions(p), [[12, 10], [22, 20], [32, 30]]);
  p.annuler();
  assert.deepEqual(positions(p), [[10, 10], [20, 20], [30, 30]]);
});

test("élément hors du groupe : déplacé seul", () => {
  const p = trois();
  p.selectionnerPlusieurs(["e1", "e2"]);
  p.deplacer("e3", 5, 0, plateau);
  assert.deepEqual(positions(p), [[10, 10], [20, 20], [35, 30]]);
});

test("élément du groupe déjà hors plateau : aucun saut, et il ne sort pas davantage", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([pt(100, 100), pt(50, -60)]);
  p.selectionnerPlusieurs(["e1", "e2"]);
  p.deplacer("e1", 1, 0, plateau);                       // glisser en X : Y ne bouge pas
  assert.deepEqual(positions(p), [[101, 100], [51, -60]]);
  p.deplacer("e1", 0, -5, plateau);                      // plus loin dehors : refusé
  assert.deepEqual(positions(p), [[101, 100], [51, -60]]);
  p.deplacer("e1", 0, 20, plateau);                      // vers l'intérieur : accepté
  assert.deepEqual(positions(p), [[101, 120], [51, -40]]);
});

test("groupe qui dépasse des deux côtés : un glisser nul ne déplace rien", () => {
  const p = creerProjet(recetteInitiale(null));
  p.ajouter([pt(-10, 10), pt(400, 10)]);
  p.selectionnerPlusieurs(["e1", "e2"]);
  p.deplacer("e1", 0, 0, plateau);
  assert.deepEqual(positions(p), [[-10, 10], [400, 10]]);
});

test("recouvrement : réglable, borné à 0, annulable, et gardé quand la recette est rechargée", () => {
  const p = creerProjet(recetteInitiale({}));
  p.ajouter([{ type: "cordon", forme: "libre", params: {}, chemin: [[0, 0], [100, 0], [100, 40], [0, 40], [0, 0]] }]);
  p.modifierElement("e1", { recouvrement_mm: 45 });
  const { recette, elements } = p.etat();
  const q = creerProjet(recetteInitiale({}));
  q.charger({ id: "r", recette, elements });
  assert.equal(q.etat().elements[0].recouvrement_mm, 45);
  q.modifierElement("e1", { recouvrement_mm: -3 });
  assert.equal(q.etat().elements[0].recouvrement_mm, 0);
  q.modifierElement("e1", { recouvrement_mm: null });
  assert.equal(q.etat().elements[0].recouvrement_mm, null);
  q.annuler();
  assert.equal(q.etat().elements[0].recouvrement_mm, 0);
});
