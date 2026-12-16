import test from "node:test";
import assert from "node:assert/strict";
import { vueEtape } from "../js/pages/banc/miseenroute.js";

const etape = (o) => ({ id: "x", titre: "Titre", etat: "ok", detail: "détail", action: null, libelle: null, ...o });

test("étape ok : badge OK sans action", () => {
  const v = vueEtape(etape({}));
  assert.deepEqual(v.badge, { texte: "OK", classe: "b-ok" });
  assert.equal(v.action, null);
  assert.equal(v.titre, "Titre");
  assert.equal(v.detail, "détail");
});
test("étape en attente : badge À faire (b-warn) avec bouton", () => {
  const v = vueEtape(etape({ etat: "attente", action: "ping", libelle: "Lancer le ping" }));
  assert.deepEqual(v.badge, { texte: "To do", classe: "b-warn" });
  assert.deepEqual(v.action, { libelle: "Lancer le ping", appel: "ping", exigeConfirmation: false });
});
test("étape en cours : badge En cours", () => assert.deepEqual(vueEtape(etape({ etat: "en_cours" })).badge, { texte: "In progress", classe: "b-warn" }));
test("étape ko : badge À corriger (b-err)", () => assert.deepEqual(vueEtape(etape({ etat: "ko" })).badge, { texte: "To fix", classe: "b-err" }));
test("les actions qui bougent le robot exigent la confirmation", () => {
  for (const a of ["armer", "initialiser", "annuler"]) {
    assert.equal(vueEtape(etape({ etat: "attente", action: a, libelle: "x" })).action.exigeConfirmation, true, a);
  }
  for (const a of ["ping", "connecter", "desarmer", "doseur", "reseau", "recontrole"]) {
    assert.equal(vueEtape(etape({ etat: "attente", action: a, libelle: "x" })).action.exigeConfirmation, false, a);
  }
});
test("libellé par défaut si le serveur n'en donne pas", () =>
  assert.equal(vueEtape(etape({ etat: "attente", action: "ping" })).action.libelle, "Run"));

import { portInitial } from "../js/pages/banc/miseenroute.js";
test("port initial : le premier port réel, jamais la simulation quand un port existe", () => {
  assert.equal(portInitial([{ port: "COM5" }, { port: "COM3" }]), "COM5");
});
test("port initial : aucun port réel -> simulation (chaîne vide)", () => assert.equal(portInitial([]), ""));

import { portReel } from "../js/pages/banc/miseenroute.js";

test("portReel : le port réellement utilisé par le doseur connecté", () => {
  assert.equal(portReel({ connecte: true, simule: false, port: "COM5" }), "COM5");
  assert.equal(portReel({ connecte: true, simule: true, port: null }), "");
  assert.equal(portReel({ connecte: false, port: null }), null);
  assert.equal(portReel(undefined), null);
});

test("commande à copier : transmise telle quelle, null si absente", () => {
  const cmd = 'networksetup -setmanual "USB LAN" 192.168.200.250 255.255.255.0';
  assert.equal(vueEtape(etape({ etat: "ko", commande: cmd })).commande, cmd);
  assert.equal(vueEtape(etape({ etat: "ko" })).commande, null);
});
