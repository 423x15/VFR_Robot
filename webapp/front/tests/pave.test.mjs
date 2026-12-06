import test from "node:test";
import assert from "node:assert/strict";
import { autorisationPave, PAS_Z_MM, PAS_Z_DEFAUT_MM } from "../js/pages/manuel/pave.js";

test("pavé Z seul : pas courts seulement, pas par défaut proposé", () => {
  assert.ok(PAS_Z_MM.every((p) => p > 0 && p <= 5));
  assert.ok(PAS_Z_MM.includes(PAS_Z_DEFAUT_MM));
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
