import test from "node:test";
import assert from "node:assert/strict";
import { badgesDepuis, creerStore } from "../js/etat.js";

const etat = (robot, doseur) => ({
  robot: { connecte: false, arme: false, position: null, execution: null, ...robot },
  doseur: { connecte: false, defaut: false, debit_v: null, ...doseur },
  cordon_en_cours: false, pin_actif: false,
});

test("état null : serveur injoignable pour les deux", () => {
  const b = badgesDepuis(null);
  assert.deepEqual(b.robot, { texte: "Server unreachable", classe: "b-err" });
  assert.deepEqual(b.doseur, { texte: "Server unreachable", classe: "b-err" });
});
test("robot déconnecté", () => assert.deepEqual(badgesDepuis(etat({}, {})).robot, { texte: "Robot disconnected", classe: "b-idle" }));
test("robot connecté non armé", () => assert.deepEqual(badgesDepuis(etat({ connecte: true }, {})).robot, { texte: "Robot connected", classe: "b-warn" }));
test("robot armé", () => assert.deepEqual(badgesDepuis(etat({ connecte: true, arme: true }, {})).robot, { texte: "Robot armed", classe: "b-ok" }));
test("défaut doseur", () => assert.deepEqual(badgesDepuis(etat({}, { connecte: true, defaut: true })).doseur, { texte: "Doser fault", classe: "b-err" }));
test("doseur prêt", () => assert.deepEqual(badgesDepuis(etat({}, { connecte: true })).doseur, { texte: "Doser ready", classe: "b-ok" }));
test("doseur déconnecté", () => assert.deepEqual(badgesDepuis(etat({}, {})).doseur, { texte: "Doser disconnected", classe: "b-idle" }));

const faux = () => {
  const m = { creations: 0, arrete: false, fn: null };
  m.setInterval = (fn) => { m.creations++; m.fn = fn; return 7; };
  m.clearInterval = () => { m.arrete = true; };
  return m;
};

test("l'abonné reçoit l'état à chaque rafraîchissement", async () => {
  const s = creerStore(async () => ({ ok: 1 }), 1000, faux());
  const recus = [];
  s.abonner((e) => recus.push(e));
  await s.rafraichir();
  assert.deepEqual(recus, [{ ok: 1 }]);
  assert.deepEqual(s.courant(), { ok: 1 });
});
test("échec du serveur : null sans exception, puis reprise toute seule", async () => {
  let panne = true;
  const s = creerStore(async () => { if (panne) throw new Error("coupé"); return { ok: 2 }; }, 1000, faux());
  const recus = [];
  s.abonner((e) => recus.push(e));
  await s.rafraichir();
  panne = false;
  await s.rafraichir();
  assert.deepEqual(recus, [null, { ok: 2 }]);
});
test("se désabonner : plus de notification", async () => {
  const s = creerStore(async () => ({}), 1000, faux());
  let n = 0;
  const stop = s.abonner(() => n++);
  await s.rafraichir();
  stop();
  await s.rafraichir();
  assert.equal(n, 1);
});
test("arreter stoppe le minuteur", () => {
  const m = faux();
  const s = creerStore(async () => ({}), 1000, m);
  s.demarrer();
  s.arreter();
  assert.equal(m.arrete, true);
});
test("deux demarrer ne créent qu'un minuteur", () => {
  const m = faux();
  const s = creerStore(async () => ({}), 1000, m);
  s.demarrer();
  s.demarrer();
  assert.equal(m.creations, 1);
});

test("pas de chevauchement : un appel en cours bloque les suivants", async () => {
  let resoudre, appels = 0;
  const lent = () => { appels++; return new Promise((r) => { resoudre = r; }); };
  const s = creerStore(lent, 1000, faux());
  const p1 = s.rafraichir();
  await s.rafraichir();
  assert.equal(appels, 1);
  resoudre({ ok: 3 });
  await p1;
  const p3 = s.rafraichir();
  assert.equal(appels, 2);
  resoudre({ ok: 4 });
  await p3;
});
test("badges : robot et doseur simulés sont signalés", () => {
  const b = badgesDepuis(etat({ connecte: true, arme: true, simule: true }, { connecte: true, simule: true }));
  assert.deepEqual(b.robot, { texte: "Robot simulated", classe: "b-warn" });
  assert.deepEqual(b.doseur, { texte: "Doser simulated", classe: "b-warn" });
});
