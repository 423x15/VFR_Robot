import test from "node:test";
import assert from "node:assert/strict";
import { cheminPiece, brouillonPiece, zPieceManquant, hauteurPieceMax } from "../js/pages/atelier/piece.js";
import { creerProjet } from "../js/pages/atelier/projet.js";
import { recetteInitiale, nomElement, recalculerChemin } from "../js/pages/atelier/modele.js";
import { construireRequete, etatBoutons } from "../js/pages/atelier/execution.js";

const plateau = { largeur: 320, profondeur: 300, calibre: true };
const proche = (a, b) => a.forEach((p, i) => p.forEach((x, k) => assert.ok(Math.abs(x - b[i][k]) < 1e-6, `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`)));
export const TRAJECTOIRE = { chemin_local: [[-10, -5], [10, -5], [10, 5], [-10, -5]], empreinte: [[-20, -10], [20, -10], [20, 10], [-20, 10]],
  longueur_mm: 52.4, largeur_mm: 3, hauteur_piece_mm: 20, profondeur_face_mm: 2 };
const nouveau = () => { const p = creerProjet({ ...recetteInitiale({ z_depot_mm: 56, z_deplacement_mm: 20 }) }); p.ajouter([brouillonPiece(TRAJECTOIRE, "box.stl", plateau)]); return p; };
const seul = (p) => p.etat().elements[0];

test("pose : 90° envoie +u vers l'avant (sens horaire à l'écran)", () => {
  proche(cheminPiece({ chemin_local: [[10, 0]], pose: { u: 0, v: 10, angle_deg: 90 } }), [[0, 20]]);
});

test("cordon créé au centre du plateau, nommé Part bead, sans Z de dépôt", () => {
  const e = seul(nouveau());
  assert.deepEqual(e.params.pose, { u: 160, v: 150, angle_deg: 0 });
  proche(e.chemin.slice(0, 2), [[150, 145], [170, 145]]);
  assert.equal(nomElement(e), "Part bead");
  assert.equal(zPieceManquant(e), true);
});

test("le chemin suit la pose (recalcul, déplacement, réglage)", () => {
  const p = nouveau();
  proche(recalculerChemin({ ...seul(p), params: { ...seul(p).params, pose: { u: 100, v: 100, angle_deg: 0 } } }).chemin.slice(0, 1), [[90, 95]]);
  p.deplacer("e1", 5, 0, plateau);
  assert.equal(seul(p).params.pose.u, 165);
  proche(seul(p).chemin.slice(0, 1), [[155, 145]]);
  p.reglerPose("e1", { angle_deg: 180 }, plateau);
  proche(seul(p).chemin.slice(0, 1), [[175, 155]]);
  p.annuler();
  assert.equal(seul(p).params.pose.angle_deg, 0);
});

test("réglage de pose : valeur non finie ignorée, position bornée au plateau", () => {
  const p = nouveau(), avant = seul(p);
  p.reglerPose("e1", { angle_deg: NaN, u: undefined }, plateau);
  assert.equal(seul(p), avant);
  p.reglerPose("e1", { u: 9999 }, plateau);
  assert.equal(seul(p).params.pose.u, 320);
});

test("Z de la pièce : manquant jusqu'à la saisie, de nouveau après « Clear heights »", () => {
  const p = nouveau();
  p.modifierElement("e1", { z_depot_mm: 38 });
  assert.equal(zPieceManquant(seul(p)), false);
  p.effacerHauteurs("e1");
  assert.equal(zPieceManquant(seul(p)), true);
  assert.equal(zPieceManquant({ type: "cordon", forme: "ligne", z_depot_mm: null }), false);
});

test("hauteur de la plus haute pièce du projet", () => {
  const p = nouveau();
  assert.equal(hauteurPieceMax(p.etat().elements), 20);
  assert.equal(hauteurPieceMax([{ type: "point" }]), null);
});

test("sans Z de pièce, Run et Dry run sont désactivés", () => {
  const OK = { robot: { connecte: true, arme: true }, doseur: { connecte: true, defaut: false } };
  const b = etatBoutons({ etatServeur: OK, nbElements: 1, zoneDegagee: true, enCours: false, calibre: true, zPieceManquant: true });
  assert.equal(b.lancer.actif, false); assert.equal(b.essai.actif, false);
  assert.equal(b.lancer.raison, "Set the dispense Z of the part bead (Check with robot)");
});

test("la requête porte les hauteurs de la pièce, et seulement pour elle", () => {
  const p = nouveau(); p.modifierElement("e1", { z_depot_mm: 38 });
  p.ajouter([{ type: "cordon", forme: "ligne", chemin: [[0, 0], [10, 0]], params: {} }]);
  const [a, b] = construireRequete(p.etat(), { sansDosage: true }).elements;
  assert.equal(a.hauteur_piece_mm, 20); assert.equal(a.profondeur_face_mm, 2); assert.equal(a.z_depot_mm, 38);
  assert.ok(!("hauteur_piece_mm" in b));
});

import { arretsAssistant, enregistrerZ, corpsAller } from "../js/pages/atelier/assistant-z.js";
import { sauvegarder, restaurer } from "../js/pages/atelier/memoire.js";
import { empreintePiece } from "../js/pages/atelier/piece.js";

test("assistant : un seul Z enregistré vaut pour tout le cordon de pièce", () => {
  const p = nouveau();
  assert.ok(arretsAssistant(seul(p)).every((a) => a.z === null));
  enregistrerZ(p, seul(p), arretsAssistant(seul(p))[1], 38);
  assert.equal(seul(p).z_depot_mm, 38);
  assert.ok(!seul(p).profil_z);
  assert.ok(arretsAssistant(seul(p)).every((a) => a.z === 38));
});

test("assistant : tout déplacement porte la hauteur de la plus haute pièce, même vers un autre élément", () => {
  const p = nouveau(); p.ajouter([{ type: "point", x: 10, y: 10 }]);
  assert.deepEqual(corpsAller({ u: 10, v: 10 }, p.etat()), { u: 10, v: 10, z_deplacement_mm: 20, hauteur_piece_mm: 20 });
  p.supprimer("e1");
  assert.deepEqual(corpsAller({ u: 10, v: 10 }, p.etat()), { u: 10, v: 10, z_deplacement_mm: 20 });
});

test("rechargement : pose et hauteurs conservées, un Z absent reste absent, un Z enseigné reste", () => {
  const d = {}, s = { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = v; }, removeItem: (k) => { delete d[k]; } };
  const p = nouveau(); p.reglerPose("e1", { angle_deg: 30, u: 100 }, plateau);
  sauvegarder(p, s);
  const q = creerProjet(recetteInitiale(null)); assert.equal(restaurer(q, s), true);
  assert.deepEqual(seul(q).params, seul(p).params); assert.equal(seul(q).z_depot_mm, null);
  proche(seul(q).chemin, seul(p).chemin);
  p.modifierElement("e1", { z_depot_mm: 38 }); sauvegarder(p, s);
  const r = creerProjet(recetteInitiale(null)); restaurer(r, s); assert.equal(seul(r).z_depot_mm, 38);
});

test("l'empreinte suit la pose", () => {
  proche(empreintePiece(seul(nouveau()).params).slice(0, 1), [[140, 140]]);
});

import { faceDuTriangle, trace3d, libelleFace, avertissementUnites } from "../js/pages/atelier/piece.js";
import { appeler } from "../js/api.js";

test("3D : triangle touché → face, et chemin local replacé sur la pièce (sans miroir)", () => {
  const faces = [{ id: 0, triangles: [0, 1] }, { id: 1, triangles: [5] }];
  assert.equal(faceDuTriangle(faces, 5), 1); assert.equal(faceDuTriangle(faces, 3), null);
  assert.deepEqual(trace3d([[-10, -5]], [[0, 0, 0], [80, 50, 20]], 18), [[30, 30, 18]]);   // v négatif = arrière = y STL plus grand
});

test("libellés des faces et avertissement d'unités", () => {
  assert.equal(libelleFace({ nature: "ring", largeur_mm: 3, profondeur_mm: 2, aire_mm2: 640 }), "Ring · 3 mm wide · 2 mm below the top");
  assert.equal(libelleFace({ nature: "solid", profondeur_mm: 0, aire_mm2: 2368.4 }), "Plain face · 2368 mm² · top");
  assert.equal(libelleFace({ nature: "other", profondeur_mm: 0, aire_mm2: 12 }), "Unsupported face · 12 mm² · top");
  assert.equal(avertissementUnites([80, 50, 20], plateau), null);
  assert.match(avertissementUnites([0.08, 0.05, 0.02], plateau), /millimetres/);
  assert.match(avertissementUnites([800, 500, 200], plateau), /millimetres/);
});

test("appeler : un corps brut part tel quel, les erreurs restent lisibles", async () => {
  let vu;
  const ok = async (url, init) => { vu = init; return { ok: true, status: 200, json: async () => ({ id: "x" }) }; };
  const octets = new Uint8Array([1, 2, 3]);
  assert.deepEqual(await appeler("/api/piece", { methode: "POST", brut: octets }, ok), { id: "x" });
  assert.equal(vu.body, octets); assert.equal(vu.headers["Content-Type"], "application/octet-stream");
  const ko = async () => ({ ok: false, status: 422, json: async () => ({ detail: "unreadable file" }) });
  await assert.rejects(appeler("/api/piece", { methode: "POST", brut: octets }, ko), /unreadable file/);
});

import { peutEntrer } from "../js/pages/atelier/demo.js";

test("la requête n'hérite jamais du Z pour une pièce et porte son empreinte posée", () => {
  const p = nouveau();
  const [a] = construireRequete(p.etat(), { sansDosage: true }).elements;
  assert.equal(a.z_depot_mm, null);
  proche(a.empreinte_piece.slice(0, 1), [[140, 140]]);
});

test("mode démo refusé tant qu'un cordon de pièce est dans le dessin", () => {
  const r = peutEntrer({ enCours: false, aUnePiece: true });
  assert.equal(r.ok, false); assert.match(r.raison, /part bead/);
});
