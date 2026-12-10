import test from "node:test";
import assert from "node:assert/strict";
import { libelleStatut, filtrer, meta, vignetteSvg } from "../js/pages/recettes/modele.js";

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
