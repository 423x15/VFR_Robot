import test from "node:test";
import assert from "node:assert/strict";
import { traitsTexte, normaliserMessage, CARACTERES, HAUTEUR_LETTRE_MM, elementsTexte } from "../js/pages/atelier/texte.js";

const boite = (r) => {
  const pts = [...r.traits.flat(), ...r.points];
  const us = pts.map((p) => p[0]), vs = pts.map((p) => p[1]);
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
};

test("toutes les lettres, chiffres et la ponctuation courante ont un dessin", () => {
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?-':+/()") assert.ok(CARACTERES.includes(c), c);
});

test("minuscules et accents écrits en capitales classiques ; caractères inconnus signalés", () => {
  assert.deepEqual(normaliserMessage("Été à Paris"), { texte: "ETE A PARIS", inconnus: [] });
  assert.deepEqual(normaliserMessage("a#b€"), { texte: "AB", inconnus: ["#", "€"] });
  assert.deepEqual(normaliserMessage("ab\r\ncd"), { texte: "AB\nCD", inconnus: [] });
});

test("un H de 20 mm : trois traits, 20 mm de haut, coin haut-gauche à l'origine", () => {
  const r = traitsTexte("H", { origine: [10, 50], hauteur_mm: 20 });
  assert.equal(r.traits.length, 3);
  assert.deepEqual(r.points, []);
  const b = boite(r);
  assert.ok(Math.abs(b.v0 - 50) < 1e-9 && Math.abs(b.v1 - 70) < 1e-9);     // v vers l'avant : le haut de la lettre est à l'origine
  assert.ok(Math.abs(b.u0 - 10) < 1e-9);
  assert.ok(Math.abs(r.largeur_mm - (b.u1 - 10)) < 1e-9);
});

test("O : un seul trait fermé, sans points en double", () => {
  const [o] = traitsTexte("O", { origine: [0, 0], hauteur_mm: 30 }).traits;
  const d = Math.hypot(o[0][0] - o.at(-1)[0], o[0][1] - o.at(-1)[1]);
  assert.ok(d < 0.01);
  for (let i = 1; i < o.length; i++) assert.ok(Math.hypot(o[i][0] - o[i - 1][0], o[i][1] - o[i - 1][1]) > 0.05);
});

test("le point et le point d'exclamation donnent des points de dosage", () => {
  assert.equal(traitsTexte(".", { origine: [0, 0], hauteur_mm: 20 }).points.length, 1);
  const r = traitsTexte("!", { origine: [0, 0], hauteur_mm: 20 });
  assert.equal(r.traits.length, 1); assert.equal(r.points.length, 1);
});

test("les lettres avancent de gauche à droite, l'espace aussi ; un retour à la ligne descend", () => {
  const ab = traitsTexte("AB", { origine: [0, 0], hauteur_mm: 10 });
  const a = traitsTexte("A", { origine: [0, 0], hauteur_mm: 10 });
  assert.ok(ab.largeur_mm > a.largeur_mm * 1.8);
  assert.ok(traitsTexte("A B", { origine: [0, 0], hauteur_mm: 10 }).largeur_mm > ab.largeur_mm);
  const deux = traitsTexte("A\nA", { origine: [0, 0], hauteur_mm: 10 });
  assert.ok(deux.hauteur_mm > 20);
  assert.ok(Math.max(...deux.traits.flat().map((p) => p[1])) > 20);
});

test("la taille suit la hauteur demandée", () => {
  const p = traitsTexte("VISCOTEC", { origine: [0, 0], hauteur_mm: 10 }), g = traitsTexte("VISCOTEC", { origine: [0, 0], hauteur_mm: 40 });
  assert.ok(Math.abs(g.largeur_mm - 4 * p.largeur_mm) < 1e-6);
  assert.equal(HAUTEUR_LETTRE_MM.defaut, 30);
});

test("éléments de l'Atelier : un cordon par trait (le message en mémoire), un point par point", () => {
  const els = elementsTexte("HI!", { origine: [0, 0], hauteur_mm: 20 });
  const cordons = els.filter((e) => e.type === "cordon"), points = els.filter((e) => e.type === "point");
  assert.equal(cordons.length, 3 + 1 + 1); assert.equal(points.length, 1);
  assert.equal(cordons[0].forme, "libre");
  assert.deepEqual(cordons[0].params.texte, { message: "HI!", lettre: "H" });
  assert.equal(cordons[4].params.texte.lettre, "!");
});

// Égalité à 1e-6 mm près : sinus et cosinus ne sont pas identiques à la dernière décimale d'une machine à l'autre (CI Linux).
const proches = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= 1e-6
  : Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => proches(x, b[i]))
  : a && b && typeof a === "object" && typeof b === "object" ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => proches(a[k], b[k]))
  : a === b);

test("parité avec le serveur MCP : mêmes tracés que le fichier de référence (voir generer-parite-texte.mjs)", async () => {
  const { readFileSync } = await import("node:fs");
  const ref = JSON.parse(readFileSync(new URL("../../tests/fixtures/texte-parite.json", import.meta.url), "utf8"));
  assert.ok(ref.length >= 3);
  for (const c of ref) {
    const r = traitsTexte(c.message, { origine: c.origine, hauteur_mm: c.hauteur_mm });
    assert.ok(proches(JSON.parse(JSON.stringify(r)), c.resultat), c.message);
  }
});
