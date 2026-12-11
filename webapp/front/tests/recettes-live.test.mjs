import test from "node:test";
import assert from "node:assert/strict";
import { elementChange, dessinSvg, courbeSvg, age, sonder } from "../js/pages/recettes/live-modele.js";
import { routeDepuisHash } from "../js/router.js";

const carre = { id: "e1", type: "cordon", forme: "libre", params: {}, chemin: [[10, 10], [50, 10], [50, 50]], profil: null };
const rond = { id: "e2", type: "cordon", forme: "cercle", params: {}, chemin: [[60, 60], [80, 80]], profil: { type: "rampe", debut_v: 0, fin_v: 10 } };
const point = { id: "e3", type: "point", x: 20, y: 30, duree_s: 1, debit_v: null };
const recette = (elements, id = "a") => ({ id, elements });

test("la vue Live est une sous-page des Recettes", () =>
  assert.deepEqual(routeDepuisHash("#/recettes/live"), { page: "recettes", sous: "live" }));

test("élément mis en évidence : le dernier ajouté", () =>
  assert.equal(elementChange(recette([carre]), recette([carre, rond])), "e2"));
test("élément mis en évidence : celui qui a été modifié", () =>
  assert.equal(elementChange(recette([carre, rond]), recette([{ ...carre, chemin: [[0, 0], [1, 1]] }, rond])), "e1"));
test("rien de changé : aucun nouvel élément", () => assert.equal(elementChange(recette([carre]), recette([carre])), null));
test("première lecture ou autre recette : le dernier élément", () => {
  assert.equal(elementChange(null, recette([carre, rond])), "e2");
  assert.equal(elementChange(recette([carre, rond], "b"), recette([carre])), "e1");
});
test("recette vide : rien à mettre en évidence", () => assert.equal(elementChange(null, recette([])), null));

test("dessin : repère du plateau en mm, nouvel élément marqué", () => {
  const svg = dessinSvg(recette([carre, rond, point]), { largeur: 200, profondeur: 100 }, "e2");
  assert.match(svg, /viewBox="0 0 200 100"/);
  assert.match(svg, /class="tr" d="M10 10L50 10L50 50"/);
  assert.match(svg, /class="tr nouveau" d="M60 60L80 80"/);
  assert.match(svg, /<circle class="pt" cx="20" cy="30"/);
});
test("dessin : un élément abîmé est ignoré", () => {
  const svg = dessinSvg(recette([{ id: "x", type: "cordon" }, { id: "y", type: "point", x: "a" }, null, carre]), { largeur: 100, profondeur: 100 }, null);
  assert.equal((svg.match(/<path class="tr/g) || []).length, 1);
});

test("courbe de débit : 0 V en bas, 10 V en haut", () =>
  assert.match(courbeSvg(rond), /points="0,40 [^"]* 160,0"/));
test("courbe de débit : rien pour un point ni pour un profil abîmé", () => {
  assert.equal(courbeSvg(point), null);
  assert.equal(courbeSvg(null), null);
  assert.equal(courbeSvg({ ...rond, profil: { type: "perso" } }), null);
});

test("âge de la dernière modification", () => {
  const t = Date.parse("2026-12-09T10:00:00Z");
  const a = (s) => age("2026-12-09T10:00:00.000000+00:00", t + s * 1000);
  assert.deepEqual(a(0), { texte: "updated just now", direct: true });
  assert.deepEqual(a(5), { texte: "updated 5 s ago", direct: true });
  assert.deepEqual(a(180), { texte: "updated 3 min ago", direct: false });
  assert.deepEqual(a(7200), { texte: "updated 2 h ago", direct: false });
  assert.deepEqual(a(200000), { texte: "updated 2 d ago", direct: false });
  assert.deepEqual(age("", t), { texte: "", direct: false });
});

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

test("sondage : continue après une erreur, s'arrête sur demande", async () => {
  let n = 0;
  const vus = [];
  const arreter = sonder(async () => { n++; if (n === 1) throw new Error("réseau"); return n; }, (v, e) => vus.push(e ? "erreur" : v), 1);
  await attendre(40);
  arreter();
  const total = n;
  await attendre(20);
  assert.equal(n, total);
  assert.deepEqual(vus.slice(0, 3), ["erreur", 2, 3]);
});
test("sondage : jamais deux lectures en même temps, rien rendu après l'arrêt", async () => {
  let enCours = 0, max = 0, rendus = 0;
  const arreter = sonder(async () => { max = Math.max(max, ++enCours); await attendre(10); enCours--; }, () => rendus++, 1);
  await attendre(5);
  arreter();
  await attendre(25);
  assert.equal(max, 1);
  assert.equal(rendus, 0);
});

import { existsSync, readFileSync } from "node:fs";
import { GUIDE } from "../js/pages/recettes/live-modele.js";

test("guide de connexion : trois étapes, et le lanceur qu'il nomme existe à la racine du dépôt", () => {
  assert.equal(GUIDE.etapes.length, 3);
  assert.ok(existsSync(new URL(`../../../${GUIDE.lanceur}`, import.meta.url)));
});

import { texteInstallation } from "../js/pages/recettes/live-modele.js";

test("texte à copier, Mac : le lanceur avec --install, aucune édition manuelle, repli si la session n'est pas sur ce Mac", () => {
  const t = texteInstallation({ dossier: "/Users/jo/VFR Robot", windows: false });
  assert.ok(t.includes(`"/Users/jo/VFR Robot/${GUIDE.lanceur}" --install`));
  assert.match(t, /do NOT edit any Claude configuration file by hand/);
  assert.match(t, /cloud or Linux session/);
});
test("texte à copier, Windows : le lanceur .bat avec --install ; Claude doit renvoyer vers le double-clic s'il ne peut pas l'exécuter", () => {
  const t = texteInstallation({ dossier: "C:\\VFR_Robot", windows: true });
  assert.ok(t.includes('"C:\\VFR_Robot\\Lancer-MCP-VFR.bat" --install'));
  assert.match(t, /not on this Windows PC \(a cloud or Linux session\)/);
  assert.match(t, /double-click Lancer-MCP-VFR\.bat/);
  assert.ok(!t.includes("claude_desktop_config"));
});
test("lanceur Windows : présent, et passe par l'installateur Python", () => {
  const bat = readFileSync(new URL("../../../Lancer-MCP-VFR.bat", import.meta.url), "utf8");
  for (const attendu of ["--install", ".venv-mcp", "webapp\\requirements-mcp.txt", "installer_mcp.py", "py -3"]) {
    assert.ok(bat.includes(attendu), attendu);
  }
  assert.ok(existsSync(new URL("../../installer_mcp.py", import.meta.url)));
});

import { aIgnorer, dejaLa } from "../js/pages/recettes/live-modele.js";

test("à l'ouverture, une recette qui n'est pas en cours de construction n'est pas affichée", () => {
  const maintenant = Date.parse("2026-12-09T10:00:00Z");
  const vieille = { id: "a", version: 3, modifie: "2026-12-09T09:00:00.000000+00:00" };
  const enCours = { id: "b", version: 1, modifie: "2026-12-09T09:59:40.000000+00:00" };
  const repere = aIgnorer(vieille, maintenant);
  assert.equal(dejaLa(vieille, repere), true);
  assert.equal(dejaLa({ ...vieille, version: 4, modifie: "2026-12-09T10:00:05.000000+00:00" }, repere), false);   // modifiée depuis
  assert.equal(dejaLa({ id: "z", modifie: "2026-12-08T08:00:00.000000+00:00" }, repere), true);   // plus ancienne (la dernière a été supprimée)
  assert.equal(dejaLa(enCours, aIgnorer(enCours, maintenant)), false);
  assert.equal(dejaLa(enCours, aIgnorer(null, maintenant)), false);
});

import { cheminsLive, cordonsLive } from "../js/pages/recettes/live-modele.js";

test("3D : un chemin par cordon ou point, les éléments abîmés sont ignorés", () => {
  const c = cheminsLive([carre, point, null, { id: "x", type: "cordon" }]);
  assert.deepEqual(c, [{ id: "e1", chemin: carre.chemin }, { id: "e3", chemin: [[20, 30]] }]);
});
test("3D : les cordons posés sur la pièce, le dernier en orange", () => {
  const chemins = [{ id: "e1", chemin: [[0, 0], [1, 0]] }, { id: "e3", chemin: [[2, 2]] }];
  const reponses = [{ points: [[0, 0, 4], [1, 0, 4]] }, { points: [[2, 2, 6]] }];
  const [a, b] = cordonsLive(chemins, reponses, "e3", (u, v, h) => [u, -v, h]);
  assert.deepEqual(a.points, [[0, -0, 4], [1, -0, 4]]);
  assert.equal(a.type, "dose");
  assert.equal(b.type, "dwell");
  assert.notEqual(a.couleurs[0], b.couleurs[0]);
  assert.equal(b.couleurs[0], "#E8890C");
});

import { construction, MONTEE_MS, ETAPE_MS } from "../js/pages/recettes/live-modele.js";

test("construction : la première forme monte du plateau, puis les suivantes s'ajoutent une à une", () => {
  assert.deepEqual(construction(0, 4), { etape: 0, montee: 0, fini: false });
  assert.deepEqual(construction(MONTEE_MS / 2, 4), { etape: 0, montee: 0.5, fini: false });
  assert.deepEqual(construction(MONTEE_MS, 4), { etape: 1, montee: 1, fini: false });
  assert.deepEqual(construction(MONTEE_MS + ETAPE_MS, 4), { etape: 2, montee: 1, fini: false });
  assert.deepEqual(construction(MONTEE_MS + 2 * ETAPE_MS, 4), { etape: null, montee: 1, fini: true });
});
test("construction : une pièce d'une seule forme (ou sans étapes) monte quand même, assez longtemps pour être vue", () => {
  assert.ok(MONTEE_MS >= 2000);
  for (const n of [0, 1]) {
    assert.deepEqual(construction(MONTEE_MS / 2, n), { etape: null, montee: 0.5, fini: false });
    assert.equal(construction(MONTEE_MS, n).fini, true);
  }
});
