import test from "node:test";
import assert from "node:assert/strict";
import {
  creerElementPoint, creerElementCordon, longueurChemin, reglagesEffectifs,
  resumeElement, dureeElement, dureeTotale, dureeEstimee, recetteInitiale,
} from "../js/pages/atelier/modele.js";

const recette = { debit_v: 3, vitesse_mm_s: 50, hauteur_mm: 56.56, hauteur_deplacement_mm: 46.56, duree_point_s: 0.3 };
const ligne = (extra = {}) => creerElementCordon({ id: "e1", forme: "ligne", chemin: [[0, 0], [100, 0]], params: { longueur: 100 }, ...extra });

test("longueurChemin : segment horizontal et 3-4-5", () => {
  assert.equal(longueurChemin([[0, 0], [100, 0]]), 100);
  assert.equal(longueurChemin([[0, 0], [3, 4]]), 5);
  assert.equal(longueurChemin([[1, 1]]), 0);
});

test("créer un point et un cordon : réglages hérités à null", () => {
  assert.deepEqual(creerElementPoint({ id: "e1", x: 5, y: 6 }), { id: "e1", type: "point", x: 5, y: 6, duree_s: null, debit_v: null });
  const c = ligne();
  assert.equal(c.type, "cordon");
  assert.equal(c.profil, null);
  assert.equal(c.vitesse_mm_s, null);
  assert.equal(c.hauteur_mm, null);
});

test("résumé d'une ligne, d'un point, d'un cercle", () => {
  assert.equal(resumeElement(ligne(), recette), "Line · 100 mm · 3.0 V");
  const p = { ...creerElementPoint({ id: "e2", x: 0, y: 0 }), duree_s: 0.3 };
  assert.equal(resumeElement(p, recette), "Dot · 0.30 s · 3.0 V");
  const c = creerElementCordon({ id: "e3", forme: "cercle", chemin: [[0, 0], [1, 1]], params: { rayon: 40 } });
  assert.equal(resumeElement(c, recette), "Circle · Ø 80 mm · 3.0 V");
});

test("résumé d'un cordon libre avec profil en rampe", () => {
  const c = creerElementCordon({ id: "e4", forme: "libre", chemin: [[0, 0], [42, 0]], params: {} });
  c.profil = { type: "rampe", debut_v: 2, fin_v: 6 };
  assert.equal(resumeElement(c, recette), "Freehand bead · 42 mm · ramp 2→6 V");
});

test("durées : cordon = longueur / vitesse, point = durée, total = somme", () => {
  const p = { ...creerElementPoint({ id: "e2", x: 0, y: 0 }), duree_s: 0.3 };
  assert.equal(dureeElement(ligne(), recette), 2);
  assert.equal(dureeElement(p, recette), 0.3);
  assert.ok(Math.abs(dureeTotale([ligne(), p], recette) - 2.3) < 1e-9);
});

test("reglagesEffectifs : la valeur propre l'emporte, sinon la recette ; la vitesse est TOUJOURS celle du Banc (recette)", () => {
  assert.equal(reglagesEffectifs(ligne(), recette).vitesse_mm_s, 50);
  assert.equal(reglagesEffectifs(ligne({}), recette).hauteur_mm, 56.56);
  const c = ligne(); c.vitesse_mm_s = 30; c.hauteur_mm = 10;      // vitesse propre d'une ancienne recette : ignorée
  const r = reglagesEffectifs(c, recette);
  assert.equal(r.vitesse_mm_s, 50);
  assert.equal(r.hauteur_mm, 10);
  const p = creerElementPoint({ id: "e5", x: 0, y: 0 });
  assert.equal(reglagesEffectifs(p, recette).duree_s, 0.3);
});

test("recetteInitiale : valeurs par défaut et reprise de la config", () => {
  const d = recetteInitiale(null);
  assert.equal(d.vitesse_mm_s, 50);
  assert.equal(d.debit_v, 3);
  assert.equal(d.hauteur_mm, 5);
  assert.equal(d.hauteur_deplacement_mm, 20);
  assert.equal(d.epaisseur_mm, 0);
  const r = recetteInitiale({ vitesse_avance_mm_s: 30, hauteur_depot_mm: 3.5, hauteur_deplacement_mm: 15 });
  assert.equal(r.vitesse_mm_s, 30);
  assert.equal(r.hauteur_mm, 3.5);
  assert.equal(r.hauteur_deplacement_mm, 15);
});

import { indexDepuisY } from "../js/pages/atelier/modele.js";

test("indexDepuisY : position d'insertion parmi les lignes restantes", () => {
  assert.equal(indexDepuisY(5, [10, 30, 50]), 0);
  assert.equal(indexDepuisY(35, [10, 30, 50]), 2);
  assert.equal(indexDepuisY(500, [10, 30, 50]), 3);
  assert.equal(indexDepuisY(5, []), 0);
});

import { rayonPoint } from "../js/pages/atelier/modele.js";

test("rayonPoint : plus la dépose est longue, plus le point est gros (9 px à 0,3 s, 14 px à 0,8 s), borné", () => {
  assert.equal(rayonPoint(0.3), 9);
  assert.ok(Math.abs(rayonPoint(0.8) - 14) < 1e-9);
  assert.equal(rayonPoint(0.05), 6.5);
  assert.equal(rayonPoint(60), 20);
});

import { ecartsAuBanc } from "../js/pages/atelier/modele.js";

test("ecartsAuBanc : vitesse, hauteurs par défaut et latence viennent du Banc ; seules les valeurs différentes sont renvoyées", () => {
  const cfg = { vitesse_avance_mm_s: 40, hauteur_depot_mm: 4, hauteur_deplacement_mm: 10, materiau: { pre_dosage_s: 0.3 } };
  const r = { vitesse_mm_s: 50, hauteur_mm: 4, hauteur_deplacement_mm: 20, pre_dosage_s: 0.3, debit_v: 3 };
  assert.deepEqual(ecartsAuBanc(r, cfg), { vitesse_mm_s: 40, hauteur_deplacement_mm: 10 });
  assert.equal(ecartsAuBanc({ ...r, vitesse_mm_s: 40, hauteur_deplacement_mm: 10 }, cfg), null);
});
test("ecartsAuBanc : latence sans matériau = celle du Banc ; config illisible ou incomplète -> on ne touche qu'aux valeurs lues", () => {
  const r = { vitesse_mm_s: 50, hauteur_mm: 5, hauteur_deplacement_mm: 20, pre_dosage_s: 0.2 };
  assert.deepEqual(ecartsAuBanc(r, { pre_dosage_s: 0.1 }), { pre_dosage_s: 0.1 });
  assert.equal(ecartsAuBanc(r, null), null);
  assert.equal(ecartsAuBanc(r, { hauteur_depot_mm: "x" }), null);
});

import { creerElementCourbe, recalculerChemin } from "../js/pages/atelier/modele.js";
const cle = (u, v, type = "lisse", rayon_mm = 0) => ({ u, v, type, rayon_mm });

test("creerElementCourbe : forme courbe, chemin dérivé, points copiés", () => {
  const pts = [cle(0, 0), cle(10, 10), cle(20, 0)];
  const e = creerElementCourbe({ id: "e1", pointsCles: pts, ferme: false });
  assert.equal(e.forme, "courbe");
  assert.equal(e.type, "cordon");
  assert.ok(e.chemin.length > 10);
  assert.deepEqual(e.params.points_cles, pts);
  assert.notEqual(e.params.points_cles, pts);
  assert.equal(e.profil, null);
});
test("recalculerChemin : une courbe suit ses params", () => {
  const e = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0), cle(10, 0)], ferme: false });
  const e2 = recalculerChemin({ ...e, params: { ...e.params, points_cles: [cle(0, 0), cle(50, 0)] } });
  assert.deepEqual(e2.chemin[e2.chemin.length - 1], [50, 0]);
});
test("recalculerChemin : élément d'une autre forme inchangé", () => {
  const e = ligne();
  assert.equal(recalculerChemin(e), e);
});
test("resumeElement : une courbe s'appelle Curve", () => {
  const e = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0), cle(10, 0)], ferme: false });
  assert.match(resumeElement(e, recette), /^Curve · /);
});

import { poigneesElement } from "../js/pages/atelier/modele.js";
test("poigneesElement : ligne = début et fin (ids avec #), courbe = tous les points clés, autre = début/fin sans #", () => {
  const l = ligne();
  assert.deepEqual(poigneesElement(l).map((h) => h.id), ["e1#0", "e1#1"]);
  const c = creerElementCourbe({ id: "e2", pointsCles: [cle(0, 0), cle(10, 10, "coin", 2), cle(20, 0), cle(30, 5)], ferme: false });
  const hc = poigneesElement(c);
  assert.equal(hc.length, 6);                                   // tout point intérieur a sa poignée de rayon
  assert.deepEqual(hc.map((h) => h.id), ["e2#0", "e2#1", "e2#2", "e2#3", "e2#r1", "e2#r2"]);
  assert.equal(hc[4].forme, "rayon");
  assert.ok(hc.slice(0, 4).every((h) => h.forme === "coin"));
  assert.deepEqual([hc[2].u, hc[2].v], [20, 0]);
  const cercle = creerElementCordon({ id: "e3", forme: "cercle", chemin: [[0, 0], [1, 1], [2, 2]], params: {} });
  assert.deepEqual(poigneesElement(cercle).map((h) => h.id), ["e3", "e3"]);
  assert.deepEqual(poigneesElement(creerElementPoint({ id: "e4", x: 1, y: 1 })), []);
});

test("recalculerChemin : sinusoïde sans amplitude/périodes (ancienne recette) : chemin conservé, pas de NaN", () => {
  const e = creerElementCordon({ id: "e9", forme: "sinusoide", chemin: [[0, 0], [5, 1], [10, 0]], params: { longueur: 10 } });
  assert.equal(recalculerChemin(e), e);
});

test("resumeElement : un rectangle garde son nom", () => {
  const e = creerElementCourbe({ id: "e1", pointsCles: [cle(0, 0, "coin"), cle(10, 0, "coin"), cle(10, 5, "coin"), cle(0, 5, "coin")], ferme: true });
  e.params.modele = "rectangle";
  assert.match(resumeElement(e, recette), /^Rectangle · /);
});

import { poigneePoint, dureeDepuisPosition } from "../js/pages/atelier/modele.js";
test("poignée de durée d'un point : à R = 6 + 30√durée à droite du point, durée héritée de la recette", () => {
  const pt = creerElementPoint({ id: "e1", x: 50, y: 40 });
  const [u, v] = poigneePoint(pt, recette);
  assert.ok(Math.abs(u - (50 + 6 + 30 * Math.sqrt(0.3))) < 1e-9 && v === 40);
  const propre = { ...pt, duree_s: 4 };
  assert.ok(Math.abs(poigneePoint(propre, recette)[0] - (50 + 66)) < 1e-9);
  assert.deepEqual(poigneesElement(pt, 0.5, recette).map((h) => [h.id, h.forme]), [["e1#d", "duree"]]);
  assert.deepEqual(poigneesElement(pt), []);
});
test("dureeDepuisPosition : inverse arrondi à 0,05 s, borné 0,1–60", () => {
  const pt = creerElementPoint({ id: "e1", x: 50, y: 40 });
  for (const d of [0.3, 1, 4]) {
    const r = 6 + 30 * Math.sqrt(d);
    assert.ok(Math.abs(dureeDepuisPosition(pt, [50 + r, 40]) - d) < 0.051);
  }
  assert.equal(dureeDepuisPosition(pt, [50.5, 40]), 0.1);
  assert.equal(dureeDepuisPosition(pt, [50 + 5000, 40]), 60);
});

import { surfaceNommee } from "../js/pages/atelier/modele.js";
test("surfaceNommee : les hauteurs se lisent au-dessus de la pièce 3D si elle est posée, sinon de la table", () => {
  assert.equal(surfaceNommee({ piece: { id: "p" } }), "the part");
  assert.equal(surfaceNommee({ piece: null }), "the table");
});
test("ecartsAuBanc : une valeur du Banc hors bornes est comparée bornée (sinon réappliquée à chaque relecture)", () => {
  const r = { vitesse_mm_s: 50, hauteur_mm: 5, hauteur_deplacement_mm: 20, pre_dosage_s: 2 };
  assert.equal(ecartsAuBanc(r, { pre_dosage_s: 3 }), null);
  assert.deepEqual(ecartsAuBanc(r, { pre_dosage_s: 1 }), { pre_dosage_s: 1 });
});
test("surfaceNommee : avec une épaisseur, les hauteurs se lisent au-dessus de la surface (feuille, boîte)", () => {
  assert.equal(surfaceNommee({ piece: null, recette: { epaisseur_mm: 3 } }), "the surface");
  assert.equal(surfaceNommee({ piece: null, recette: { epaisseur_mm: 0 } }), "the table");
});
test("durée estimée : inclut montées/descentes (hauteurs) et trajets à vide à la vitesse d'approche", () => {
  const r = { ...recette, hauteur_mm: 26, hauteur_deplacement_mm: 50, duree_point_s: 0.5 };
  const p = (id, x, y) => ({ ...creerElementPoint({ id, x, y }), duree_s: 0.5 });
  assert.equal(dureeEstimee([], r, 30, 50), 0);
  // 1 point : 50/30 (départ : 0 -> Z de déplacement) + 2*24/30 (descente+montée) + 0,5 + 0,2 + 50/30 (retour)
  const un = dureeEstimee([p("a", 0, 0)], r, 30, 50);
  assert.ok(Math.abs(un - (50 / 30 + 48 / 30 + 0.7 + 50 / 30)) < 1e-9);
  // 2 points distants de 90 mm : + 90/30 de trajet XY + un second dépôt
  const deux = dureeEstimee([p("a", 0, 0), p("b", 90, 0)], r, 30, 50);
  assert.ok(Math.abs(deux - un - (3 + 48 / 30 + 0.7)) < 1e-9);
  assert.ok(deux > dureeTotale([p("a", 0, 0), p("b", 90, 0)], r) * 5);       // bien plus que le dosage seul
  // Z de déplacement absolu inconnu (zéro du plateau non mesuré) : départ et retour non comptés
  assert.ok(Math.abs(dureeEstimee([p("a", 0, 0)], r, 30) - (48 / 30 + 0.7)) < 1e-9);
});

import { zDeplacementApproche } from "../js/pages/atelier/modele.js";
test("zDeplacementApproche : zéro du plateau - surface la plus haute - hauteur de déplacement ; 0 sans zéro mesuré", () => {
  const etat = { piece: null, recette: { epaisseur_mm: 5, hauteur_deplacement_mm: 20 } };
  assert.equal(zDeplacementApproche({ calibration: { plan_z: { z0: 60 } } }, etat), 35);
  assert.equal(zDeplacementApproche({ calibration: { plan_z: { z0: 60 } } }, { ...etat, piece: { hauteur_max: 12 } }), 28);
  assert.equal(zDeplacementApproche({ calibration: {} }, etat), 0);
  assert.equal(zDeplacementApproche(null, etat), 0);
});

// ---- Cadre de sélection (2026-12-08) : un élément est pris s'il touche le cadre
import { elementsDansCadre } from "../js/pages/atelier/modele.js";
test("elementsDansCadre : point dedans, cordon qui traverse sans point dedans, élément hors du cadre", () => {
  const els = [
    { id: "a", type: "point", x: 15, y: 15 },
    { id: "b", type: "cordon", chemin: [[0, 20], [100, 20]] },          // traverse le cadre, aucun point dedans
    { id: "c", type: "cordon", chemin: [[50, 50], [60, 60]] },
    { id: "d", type: "point", x: 31, y: 15 },
  ];
  assert.deepEqual(elementsDansCadre(els, { u0: 10, v0: 10, u1: 30, v1: 30 }), ["a", "b"]);
  assert.deepEqual(elementsDansCadre(els, { u0: 0, v0: 0, u1: 0.5, v1: 0.5 }), []);
});

test("dureeEstimee : une forme remplie compte ses passes (dosage, montées/descentes)", () => {
  const rect = { id: "e1", type: "cordon", forme: "courbe", chemin: [[0, 0], [40, 0], [40, 40], [0, 40], [0, 0]], params: { ferme: true, points_cles: [] }, profil: null, vitesse_mm_s: null, hauteur_mm: null };
  const rec = { ...recetteInitiale(null), hauteur_deplacement_mm: 10 };
  const sans = dureeEstimee([rect], rec, 30, 50);
  const avec = dureeEstimee([{ ...rect, remplissage: { motif: "zigzag", ecart_mm: 2, angle_deg: 0, contour: true } }], rec, 30, 50);
  assert.ok(avec > sans + 300 / rec.vitesse_mm_s);       // ≥ 16 lignes de 36 mm environ
});

test("nom d'un trait de texte : sa lettre", async () => {
  const { nomElement } = await import("../js/pages/atelier/modele.js");
  assert.equal(nomElement({ type: "cordon", forme: "libre", params: { texte: { message: "HI", lettre: "H" } } }), "Text “H”");
  assert.equal(nomElement({ type: "cordon", forme: "libre", params: {} }), "Freehand bead");
});

test("durée d'un cordon fermé : le recouvrement s'ajoute au tour (pas pour un remplissage sans contour)", () => {
  const recette = recetteInitiale({ vitesse_avance_mm_s: 10 });
  const e = { type: "cordon", forme: "libre", params: {}, chemin: [[0, 0], [100, 0], [100, 40], [0, 40], [0, 0]] };
  assert.ok(Math.abs(dureeElement(e, recette) - 31) < 1e-9);                 // (280 + 30) / 10
  assert.ok(Math.abs(dureeElement({ ...e, recouvrement_mm: 0 }, recette) - 28) < 1e-9);
  const rempli = { ...e, remplissage: { motif: "zigzag", ecart_mm: 5, angle_deg: 0, contour: false } };
  assert.equal(dureeElement(rempli, recette, [rempli]), dureeElement({ ...rempli, recouvrement_mm: 0 }, recette, [rempli]));
});

test("rampe de jonction : réglée au Banc, reprise par la recette et réalignée quand le Banc change", () => {
  const r = recetteInitiale({ jonction: { longueur_mm: 50, courbure: 2 } });
  assert.equal(r.jonction_mm, 50); assert.equal(r.jonction_courbure, 2);
  assert.equal(recetteInitiale({}).jonction_mm, 30); assert.equal(recetteInitiale({}).jonction_courbure, 0);
  assert.deepEqual(ecartsAuBanc(r, { jonction: { longueur_mm: 40, courbure: 2 } }), { jonction_mm: 40 });
});
