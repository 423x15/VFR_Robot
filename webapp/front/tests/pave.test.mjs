import test from "node:test";
import assert from "node:assert/strict";
import { autorisationPave, PAS_MM, PAS_PIECE_MM, PAS_DEFAUT_MM } from "../js/pages/manuel/pave.js";

test("pavé : une seule rangée de pas 10 / 5 / 1 / 0,1 mm, 1 mm par défaut, aucun maintien", () => {
  assert.deepEqual(PAS_MM, [10, 5, 1, 0.1]);
  assert.equal(PAS_DEFAUT_MM, 1);
});

test("assistant de hauteur (au ras d'une pièce) : pas de 10 mm", () => {
  assert.deepEqual(PAS_PIECE_MM, [5, 1, 0.1]);
});

const etat = (robot) => ({ robot: { connecte: true, arme: true, simule: false, ...robot } });
const tout = { zoneLibre: true, etat: etat({}), liaisonOuverte: true };

test("pas d'état : robot non connecté", () => {
  const r = autorisationPave({ ...tout, etat: null });
  assert.deepEqual(r, { ok: false, niveau: "warn", texte: "Robot not connected: see Bench › Start-up." });
});
test("robot non connecté", () =>
  assert.equal(autorisationPave({ ...tout, etat: etat({ connecte: false }) }).texte, "Robot not connected: see Bench › Start-up."));
test("connecté mais non armé", () => {
  const r = autorisationPave({ ...tout, etat: etat({ arme: false }) });
  assert.equal(r.ok, false);
  assert.equal(r.texte, "Robot not armed: see Bench › Start-up.");
});
test("armé, case « Area clear » décochée", () => {
  const r = autorisationPave({ ...tout, zoneLibre: false });
  assert.equal(r.ok, false);
  assert.equal(r.texte, "Tick the box to allow movements.");
});
test("tout est bon mais liaison fermée", () => {
  const r = autorisationPave({ ...tout, liaisonOuverte: false });
  assert.equal(r.ok, false);
  assert.equal(r.texte, "Link closed: reconnect to move the robot.");
});
test("robot simulé : permis, niveau warn", () => {
  const r = autorisationPave({ ...tout, etat: etat({ simule: true }) });
  assert.deepEqual(r, { ok: true, niveau: "warn", texte: "Simulated robot: no real movement." });
});
test("robot réel : permis, niveau ok", () =>
  assert.deepEqual(autorisationPave(tout), { ok: true, niveau: "ok", texte: "Movements allowed." }));
test("priorité : non connecté l'emporte sur case décochée", () =>
  assert.equal(autorisationPave({ ...tout, zoneLibre: false, etat: etat({ connecte: false }) }).texte, "Robot not connected: see Bench › Start-up."));
