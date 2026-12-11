import test from "node:test";
import assert from "node:assert/strict";
import { libelleStatut, filtrer, meta, vignetteSvg, dossiersDe, nomDossier, ajouterVideo, urlSure, copieDe, AUCUN } from "../js/pages/recettes/modele.js";

const plateau = { largeur: 320, profondeur: 300 };

test("libelleStatut : trois cas", () => {
  assert.deepEqual(libelleStatut("teste_reel"), { texte: "Tested on the real robot", classe: "b-ok" });
  assert.deepEqual(libelleStatut("simulation"), { texte: "Simulation only", classe: "b-warn" });
  assert.deepEqual(libelleStatut("importee"), { texte: "Imported · not tested", classe: "b-idle" });
});

const R = [
  { nom: "Spirale démo salon", materiau: "Silicone A", categorie: "cordons" },
  { nom: "Potting 4 points", materiau: "Colle époxy B", categorie: "potting" },
];

test("filtrer : texte insensible à la casse et aux accents, sur nom et matériau", () => {
  assert.equal(filtrer(R, { texte: "spirale", categorie: "toutes" }).length, 1);
  assert.equal(filtrer(R, { texte: "SILICONE", categorie: "toutes" })[0].nom, "Spirale démo salon");
  assert.equal(filtrer(R, { texte: "epoxy", categorie: "toutes" })[0].nom, "Potting 4 points");
  assert.equal(filtrer(R, { texte: "", categorie: "toutes" }).length, 2);
});

test("filtrer : catégorie", () => {
  assert.deepEqual(filtrer(R, { texte: "", categorie: "potting" }).map((r) => r.nom), ["Potting 4 points"]);
  assert.deepEqual(filtrer(R, { texte: "", categorie: "cordons" }).map((r) => r.nom), ["Spirale démo salon"]);
});

test("meta : pluriel et durée arrondie", () => {
  assert.equal(meta({ nb_elements: 7, duree_s: 21.2 }), "7 elements · 21 s");
  assert.equal(meta({ nb_elements: 1, duree_s: 2.6 }), "1 element · 3 s");
  assert.equal(meta({ nb_elements: 0, duree_s: 0 }), "0 element · 0 s");
});

test("vignetteSvg : un cercle par point, un chemin par cordon, jamais de NaN", () => {
  const els = [
    { type: "point", x: 10, y: 20 },
    { type: "point", x: 30, y: 40 },
    { type: "cordon", chemin: [[0, 0], [100, 50], [160, 150]] },
  ];
  const svg = vignetteSvg(els, plateau);
  assert.equal((svg.match(/<circle/g) || []).length, 2);
  assert.equal((svg.match(/<path/g) || []).length, 1);
  assert.match(svg, /viewBox="0 0 320 300"/);
  assert.ok(!svg.includes("NaN"));
});

test("vignetteSvg : liste vide ou plateau invalide → SVG valide", () => {
  assert.match(vignetteSvg([], plateau), /^<svg[^>]*><\/svg>$/);
  assert.ok(!vignetteSvg([{ type: "point", x: 1, y: 1 }], { largeur: 0, profondeur: 0 }).includes("NaN"));
});

test("vignette : la zone de recouvrement d'une forme fermée est dessinée, pas celle d'un tracé ouvert", () => {
  const ferme = { type: "cordon", forme: "libre", chemin: [[0, 0], [100, 0], [100, 40], [0, 40], [0, 0]] };
  assert.match(vignetteSvg([ferme], null), /class="recouvrement"/);
  assert.doesNotMatch(vignetteSvg([{ ...ferme, recouvrement_mm: 0 }], null), /class="recouvrement"/);
  assert.doesNotMatch(vignetteSvg([{ ...ferme, chemin: ferme.chemin.slice(0, 3) }], null), /class="recouvrement"/);
});

// ------------------------------------------------------------------ dossiers, vidéos, copie

const RD = [{ nom: "a", dossier: "Phones" }, { nom: "b", dossier: "phones " }, { nom: "c", dossier: "Trade show" }, { nom: "d" }];

test("dossiersDe : une puce par nom sans casse ni espaces de bord, première graphie gardée", () => {
  assert.deepEqual(dossiersDe(RD), [{ nom: "Phones", n: 2 }, { nom: "Trade show", n: 1 }]);
});

test("filtrer : dossier (sans casse), Unsorted, combiné au texte", () => {
  assert.deepEqual(filtrer(RD, { dossier: "phones" }).map((r) => r.nom), ["a", "b"]);
  assert.deepEqual(filtrer(RD, { dossier: AUCUN }).map((r) => r.nom), ["d"]);
  assert.equal(filtrer(RD, { dossier: "tous" }).length, 4);
  assert.deepEqual(filtrer(RD, { dossier: "phones", texte: "b" }).map((r) => r.nom), ["b"]);
});

test("nomDossier : graphie existante, vide, trop long", () => {
  assert.equal(nomDossier("  phones ", ["Phones"]), "Phones");
  assert.equal(nomDossier("Demo", ["Phones"]), "Demo");
  assert.equal(nomDossier("   ", []), "");
  assert.throws(() => nomDossier("x".repeat(41), []), /40 characters/);
});

test("ajouterVideo : défaut Customer-only, liste neuve, refus", () => {
  const avant = [];
  assert.deepEqual(ajouterVideo(avant, { url: "https://youtu.be/x" }), [{ url: "https://youtu.be/x", visibilite: "client", note: "" }]);
  assert.equal(avant.length, 0);
  const dix = Array.from({ length: 10 }, () => ({ url: "https://a.io/v", visibilite: "client", note: "" }));
  assert.throws(() => ajouterVideo(dix, { url: "https://a.io/w" }), /10 videos/);
  assert.equal(dix.length, 10);
  assert.throws(() => ajouterVideo([], { url: "javascript:alert(1)" }), /web address/);
  assert.throws(() => ajouterVideo([], { url: "https://a.io/" + "a".repeat(500) }), /500/);
});

test("urlSure : seulement http(s)", () => {
  assert.equal(urlSure("javascript:alert(1)"), null);
  assert.equal(urlSure("file:///etc/passwd"), null);
  assert.equal(urlSure("https://a.io/v"), "https://a.io/v");
  assert.equal(urlSure(42), null);
});

test("copieDe : nom « (copy) », tronqué à 80 en gardant la fin, sans id ni dossier ni vidéos", () => {
  const r = { id: "x-1", nom: "X", materiau: "m", reglages: { a: 1 }, elements: [], piece: null, image_fond: null, dossier: "D", videos: [1], version: 4 };
  const c = copieDe(r);
  assert.equal(c.nom, "X (copy)");
  for (const k of ["id", "dossier", "videos", "version"]) assert.ok(!(k in c));
  const long = copieDe({ ...r, nom: "n".repeat(80) });
  assert.equal(long.nom.length, 80);
  assert.ok(long.nom.endsWith(" (copy)"));
});

test("copieDe : garde les métadonnées de recherche (description, application, produit, diamètre, tags)", () => {
  const r = { nom: "X", materiau: "m", reglages: {}, elements: [], description: "Epoxy bead", application: "bead", produit: "epoxy", diametre_cordon_mm: 2, tags: ["a"] };
  const c = copieDe(r);
  for (const k of ["description", "application", "produit", "diametre_cordon_mm", "tags"]) assert.deepEqual(c[k], r[k]);
  assert.ok(!("description" in copieDe({ nom: "Y", materiau: "", reglages: {}, elements: [] })));
});
