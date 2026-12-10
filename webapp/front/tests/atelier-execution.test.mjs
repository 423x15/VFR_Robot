import test from "node:test";
import assert from "node:assert/strict";
import { construireRequete, etatBoutons, libelleProgression } from "../js/pages/atelier/execution.js";
import { creerProjet } from "../js/pages/atelier/projet.js";
import { recetteInitiale, longueurChemin } from "../js/pages/atelier/modele.js";

const proche = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const nouveau = () => creerProjet({ ...recetteInitiale({ vitesse_avance_mm_s: 40, hauteur_depot_mm: 5.5, hauteur_deplacement_mm: 25 }), debit_v: 3 });
const cordon = (chemin, forme = "libre") => ({ type: "cordon", forme, chemin, params: {} });

test("cordon constant : une tension par point, réglages hérités de la recette", () => {
  const p = nouveau(); p.ajouter([cordon([[0, 0], [100, 0]])]);
  const r = construireRequete(p.etat(), { sansDosage: false });
  assert.equal(r.hauteur_deplacement_mm, 25); assert.equal(r.epaisseur_mm, 0);
  assert.equal(r.sans_dosage, false);
  assert.deepEqual(r.elements[0], { type: "cordon", points: [[0, 0], [100, 0]], tensions: [3, 3], vitesse_mm_s: 40, hauteur_mm: 5.5, numero: 1 });
});

test("rampe 2→6 V sur trois points alignés (0, 50, 100 mm) : 2, 4, 6", () => {
  const p = nouveau(); p.ajouter([cordon([[0, 0], [50, 0], [100, 0]])]);
  p.modifierElement("e1", { profil: { type: "rampe", debut_v: 2, fin_v: 6 } });
  assert.deepEqual(construireRequete(p.etat(), { sansDosage: false }).elements[0].tensions, [2, 4, 6]);
});

test("profil perso : la tension suit la distance parcourue (le virage compte)", () => {
  const p = nouveau(); p.ajouter([cordon([[0, 0], [100, 0], [100, 100]])]);        // coude au milieu du parcours (200 mm)
  p.modifierElement("e1", { profil: { type: "perso", noeuds: [[0, 2], [0.5, 8], [1, 2]] } });
  const t = construireRequete(p.etat(), { sansDosage: false }).elements[0].tensions;
  assert.deepEqual(t, [2, 8, 2]);
});

test("toutes les tensions envoyées sont entre 0 et 10 V (sinus, valeurs propres)", () => {
  const p = nouveau(); p.ajouter([cordon([[0, 0], [30, 0], [60, 0], [90, 0], [120, 0]])]);
  p.modifierElement("e1", { profil: { type: "sinus", min_v: 0, max_v: 10, periode_mm: 25 } });
  for (const v of construireRequete(p.etat(), { sansDosage: false }).elements[0].tensions) assert.ok(v >= 0 && v <= 10, String(v));
});

test("point : durée et débit hérités ou propres ; réglages de l'élément prioritaires", () => {
  const p = nouveau(); p.ajouter([{ type: "point", x: 10, y: 20 }, { type: "point", x: 30, y: 40 }]);
  p.modifierElement("e2", { duree_s: 0.8, debit_v: 5, hauteur_mm: 50, numero: 2 });
  const r = construireRequete(p.etat(), { sansDosage: true });
  assert.equal(r.sans_dosage, true);
  assert.deepEqual(r.elements[0], { type: "point", x: 10, y: 20, duree_s: 0.3, debit_v: 3, hauteur_mm: 5.5, numero: 1 });
  assert.deepEqual(r.elements[1], { type: "point", x: 30, y: 40, duree_s: 0.8, debit_v: 5, hauteur_mm: 50, numero: 2 });
});

const OK = { robot: { connecte: true, arme: true }, doseur: { connecte: true, defaut: false }, cordon_en_cours: false };
const base = { etatServeur: OK, nbElements: 2, zoneDegagee: true, enCours: false, calibre: true };

test("boutons actifs quand tout est réuni", () => {
  const b = etatBoutons(base);
  assert.equal(b.lancer.actif, true); assert.equal(b.essai.actif, true);
});

test("raisons d'inactivité : serveur, robot, armement, doseur, défaut, calibration, éléments, zone, exécution", () => {
  const cas = [
    [{ etatServeur: null }, /unreachable/i],
    [{ etatServeur: { ...OK, robot: { connecte: false, arme: false } } }, /robot.*connect/i],
    [{ etatServeur: { ...OK, robot: { connecte: true, arme: false } } }, /armed/i],
    [{ etatServeur: { ...OK, doseur: { connecte: false, defaut: false } } }, /dispenser/i],
    [{ etatServeur: { ...OK, doseur: { connecte: true, defaut: true } } }, /fault/i],
    [{ calibre: false }, /calibr/i],
    [{ etatServeur: { ...OK, robot: { connecte: true, arme: true, execution: "retour_origine" } } }, /robot action/i],
    [{ nbElements: 0 }, /run/i],
    [{ zoneDegagee: false }, /area/i],
    [{ enCours: true }, /in progress/i],
  ];
  for (const [patch, motif] of cas) {
    const b = etatBoutons({ ...base, ...patch });
    assert.equal(b.lancer.actif, false, JSON.stringify(patch));
    assert.equal(b.essai.actif, false, JSON.stringify(patch));
    assert.match(b.lancer.raison, motif, JSON.stringify(patch));
  }
});

test("libellé de progression", () => {
  assert.equal(libelleProgression({ index: 2, total: 7, kind: "cordon" }), "Element 3 / 7 · Bead");
  assert.equal(libelleProgression({ index: 0, total: 1, kind: "point" }), "Element 1 / 1 · Dot");
});

test("construireRequete : recette_id seulement s'il est fourni", async () => {
  const { construireRequete } = await import("../js/pages/atelier/execution.js");
  const { creerProjet } = await import("../js/pages/atelier/projet.js");
  const { recetteInitiale } = await import("../js/pages/atelier/modele.js");
  const p = creerProjet(recetteInitiale(null)); p.ajouter([{ type: "point", x: 1, y: 1 }]);
  assert.ok(!("recette_id" in construireRequete(p.etat(), { sansDosage: false })));
  assert.equal(construireRequete(p.etat(), { sansDosage: false, recetteId: "abc-123" }).recette_id, "abc-123");
});

test("construireRequete : recette_version transmise avec recette_id", async () => {
  const { construireRequete } = await import("../js/pages/atelier/execution.js");
  const { creerProjet } = await import("../js/pages/atelier/projet.js");
  const { recetteInitiale } = await import("../js/pages/atelier/modele.js");
  const p = creerProjet(recetteInitiale(null)); p.ajouter([{ type: "point", x: 1, y: 1 }]);
  const r = construireRequete(p.etat(), { sansDosage: false, recetteId: "abc", recetteVersion: 5 });
  assert.equal(r.recette_version, 5);
});

test("Lancer en deux temps : le dessin modifié entre les deux appuis annule la confirmation", async () => {
  const { suiteAppuiLancer } = await import("../js/pages/atelier/execution.js");
  assert.equal(suiteAppuiLancer({ armee: false, instantaneArme: null, instantane: "A" }), "armer");
  assert.equal(suiteAppuiLancer({ armee: true, instantaneArme: "A", instantane: "A" }), "confirmer");
  assert.equal(suiteAppuiLancer({ armee: true, instantaneArme: "A", instantane: "B" }), "annuler");
});

test("cordon peint : les tensions envoyées au serveur sont celles du profil peint", async () => {
  const { tensionA } = await import("../js/pages/atelier/profils.js");
  const p = nouveau(); p.ajouter([cordon([[0, 0], [50, 0], [100, 0]])]);
  p.debutTrait("e1", { v: 2, tailleMm: 20, durete: 1, force: 1, gomme: false });
  p.poserTrait("e1", 50, 0, 0.5); p.finTrait();
  const e = p.etat().elements[0];
  const r = construireRequete(p.etat(), { sansDosage: false });
  assert.equal(r.elements[0].tensions.length, 3);
  proche(r.elements[0].tensions[1], tensionA(e.profil, 0.5, 100), 1e-9);
  proche(r.elements[0].tensions[1], 2, 1e-6);
  proche(r.elements[0].tensions[0], 3, 1e-6);
});

test("cordon à hauteur variable : hauteurs_mm de même longueur que points ; sans repère : aucune clé hauteurs_mm", () => {
  const p = nouveau();
  p.ajouter([{ type: "cordon", forme: "ligne", chemin: [[0, 0], [50, 0], [100, 0]], params: { longueur: 100 } }]);
  assert.equal("hauteurs_mm" in construireRequete(p.etat(), { sansDosage: false }).elements[0], false);
  p.marquerZ("e1", { f: 0 }, 50); p.marquerZ("e1", { f: 1 }, 60);
  const r = construireRequete(p.etat(), { sansDosage: false }).elements[0];
  assert.equal(r.hauteurs_mm.length, r.points.length);
  proche(r.hauteurs_mm[0], 50, 1e-6); proche(r.hauteurs_mm[1], 55, 1e-6); proche(r.hauteurs_mm[2], 60, 1e-6);
});

// ---- Remplissage (2026-12-08) : une forme remplie part en contour puis passes
import { numerosEnvoyes, signatureProjet } from "../js/pages/atelier/execution.js";
const carreFerme = () => ({ type: "cordon", forme: "courbe", chemin: [[10, 10], [50, 10], [50, 50], [10, 50], [10, 10]],
  params: { ferme: true, points_cles: [{ u: 10, v: 10, rayon_mm: 0 }, { u: 50, v: 10, rayon_mm: 0 }, { u: 50, v: 50, rayon_mm: 0 }, { u: 10, v: 50, rayon_mm: 0 }] } });

test("forme remplie, contour coché : contour d'abord, puis passes exactes, toutes numérotées comme la forme", () => {
  const p = nouveau();
  const [a] = p.ajouter([carreFerme(), { type: "point", x: 100, y: 100 }]);
  p.modifierRemplissage(a, {});
  const els = construireRequete(p.etat(), { sansDosage: false }).elements;
  assert.ok(els.length >= 3);
  assert.equal(els[0].chemin_exact, undefined);
  assert.ok(els[0].points.length > p.etat().elements[0].chemin.length);          // contour fermé : trajet avec recouvrement
  assert.equal(els[0].tensions[0], 0);
  for (const e of els.slice(1, -1)) { assert.equal(e.chemin_exact, true); assert.equal(e.numero, 1); assert.equal(e.type, "cordon"); }
  assert.equal(els[0].numero, 1);
  assert.deepEqual(els.at(-1).numero, 2);
  assert.deepEqual(numerosEnvoyes(p.etat()), els.map((e) => e.numero));
});

test("contour décoché : seulement les passes", () => {
  const p = nouveau();
  const [a] = p.ajouter([carreFerme()]);
  p.modifierRemplissage(a, { contour: false });
  const els = construireRequete(p.etat(), { sansDosage: false }).elements;
  assert.ok(els.length >= 1 && els.every((e) => e.chemin_exact === true));
});

test("profil de débit sur la forme : les passes restent au débit de base, constant", () => {
  const p = nouveau();
  const [a] = p.ajouter([carreFerme()]);
  p.modifierElement(a, { debit_v: 4, profil: { type: "rampe", debut_v: 1, fin_v: 8 } });
  p.modifierRemplissage(a, {});
  const passes = construireRequete(p.etat(), { sansDosage: false }).elements.filter((e) => e.chemin_exact);
  assert.ok(passes.length);
  for (const e of passes) assert.ok(e.tensions.every((t) => t === 4));
});

test("trop petit pour être rempli : seul le contour part", () => {
  const p = nouveau();
  const [a] = p.ajouter([carreFerme()]);
  p.modifierRemplissage(a, { ecart_mm: 20 });
  const els = construireRequete(p.etat(), { sansDosage: false }).elements;
  assert.equal(els.length, 1);
  assert.equal(els[0].chemin_exact, undefined);
});

test("la signature change avec l'écartement ; la progression affiche le numéro de la forme", () => {
  const p = nouveau();
  const [a] = p.ajouter([carreFerme()]);
  p.modifierRemplissage(a, {});
  const s1 = signatureProjet(p.etat());
  p.modifierRemplissage(a, { ecart_mm: 3 });
  assert.notEqual(signatureProjet(p.etat()), s1);
  assert.equal(libelleProgression({ index: 3, total: 4, kind: "cordon" }, [1, 1, 1, 2]), "Element 2 / 2 · Bead");
  assert.equal(libelleProgression({ index: 0, total: 3, kind: "point" }), "Element 1 / 3 · Dot");
});

// Raison d'un Run / Dry run impossible, affichée en clair dans la barre (plus seulement en infobulle) avec un lien vers le Banc.
test("raison visible : calibration et zéro manquants mènent à Bench › Calibration, mise en route à Start-up", async () => {
  const { alerteLancer } = await import("../js/pages/atelier/execution.js");
  assert.deepEqual(alerteLancer("Table not calibrated (Bench screen, Calibration)"),
    { texte: "Table not calibrated (Bench screen, Calibration)", lien: "#/banc/calibration", libelleLien: "Calibrate" });
  assert.equal(alerteLancer("Measure the table zero first (Bench › Calibration)").lien, "#/banc/calibration");
  assert.equal(alerteLancer("Robot not armed (Bench screen, Start-up)").lien, "#/banc/miseenroute");
  assert.equal(alerteLancer("Run a successful dry run first").lien, null);
  for (const r of ["", "Nothing to run", "Run in progress", "Tick “area clear, hand on the emergency stop”"]) assert.equal(alerteLancer(r), null);
});

const carre = [[0, 0], [100, 0], [100, 40], [0, 40], [0, 0]];

test("cordon fermé : trajet déroulé avec recouvrement, débit en rampe de 0 au débit de la forme puis retour à 0", () => {
  const p = nouveau(); p.ajouter([cordon(carre)]);
  const c = construireRequete(p.etat(), { sansDosage: false }).elements[0];
  assert.equal(c.points.length, c.tensions.length);
  proche(c.tensions[0], 0); proche(c.tensions[c.tensions.length - 1], 0); proche(Math.max(...c.tensions), 3);
  proche(longueurChemin(c.points), 280 + 30, 1e-6);
  assert.deepEqual(c.points[0].map(Math.round), [35, 0]);          // 15 mm avant le milieu du grand côté
});

test("recouvrement à 0 : le tracé part tel quel, débit plein", () => {
  const p = nouveau(); p.ajouter([cordon(carre)]);
  p.modifierElement("e1", { recouvrement_mm: 0 });
  const c = construireRequete(p.etat(), { sansDosage: false }).elements[0];
  assert.deepEqual(c.points, carre); assert.deepEqual(c.tensions, [3, 3, 3, 3, 3]);
});

test("profil et hauteurs restent au même endroit de la pièce quand le trajet est déroulé", () => {
  const cles = [[0, 0, 4], [100, 0], [100, 40, 8], [0, 40]].map(([u, v, h]) => ({ u, v, rayon_mm: 0, ...(h ? { h_mm: h } : {}) }));
  const p = nouveau(); p.ajouter([{ type: "cordon", forme: "courbe", chemin: carre, params: { ferme: true, points_cles: cles } }]);
  p.modifierElement("e1", { profil: { type: "perso", noeuds: [[0, 2], [0.5, 8], [1, 2]] } });
  const c = construireRequete(p.etat(), { sansDosage: false }).elements[0];
  assert.equal(c.hauteurs_mm.length, c.points.length);
  const i = c.points.findIndex(([u, v]) => Math.hypot(u - 100, v - 40) < 1e-9);       // fraction 0,5 du tracé d'origine
  proche(c.tensions[i], 8, 1e-6); proche(c.hauteurs_mm[i], 8, 1e-6);
});

test("contour presque fermé (0,4 mm d'écart) avec hauteurs : pas de saut de hauteur à la jointure", () => {
  const chemin = Array.from({ length: 80 }, (_, i) => { const a = (i / 79) * (2 * Math.PI - 0.4 / 30); return [100 + 30 * Math.cos(a), 100 + 30 * Math.sin(a)]; });
  const p = nouveau(); p.ajouter([cordon(chemin)]);
  const { recette, elements } = p.etat();
  const q = nouveau(); q.charger({ recette, elements: [{ ...elements[0], profil_h: { reperes: [[0, 1], [1, 6]] } }] });
  const c = construireRequete(q.etat(), { sansDosage: false }).elements[0];
  for (let i = 1; i < c.hauteurs_mm.length; i++) assert.ok(Math.abs(c.hauteurs_mm[i] - c.hauteurs_mm[i - 1]) < 3, `saut au point ${i}`);
});
