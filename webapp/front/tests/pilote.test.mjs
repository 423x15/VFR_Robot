import test from "node:test";
import assert from "node:assert/strict";
import { creerPilote } from "../js/pages/manuel/pilote.js";

const X = (sens) => ({ action: "robot_continu", params: { axe: "X", sens } });
const Y = (sens) => ({ action: "robot_continu", params: { axe: "Y", sens } });
const L = (action, params = {}) => ({ action, params });

function banc({ modePas = false, actif = true } = {}) {
  const msgs = [], debits = [], changes = [];
  const p = creerPilote({
    envoyer: (m) => msgs.push(m), getNiveau: () => 1, getPasMm: () => 2.5, getModePas: () => modePas,
    getDebit: () => 3.5, onDebit: (d) => debits.push(d), onChange: (e) => changes.push(e),
  });
  p.activer(actif);
  msgs.length = 0;
  return { p, msgs, debits, changes };
}

test("inactif : presser n'envoie rien", () => {
  const { p, msgs } = banc({ actif: false });
  p.presser("a", X(1));
  assert.deepEqual(msgs, []);
});
test("jog continu : un jog avec axe, sens, niveau", () => {
  const { p, msgs } = banc();
  p.presser("a", X(1));
  assert.deepEqual(msgs, [{ type: "jog", axe: "X", sens: 1, niveau: 1 }]);
  assert.equal(p.battementNecessaire(), true);
});
test("relâcher : un stop", () => {
  const { p, msgs } = banc();
  p.presser("a", X(1)); msgs.length = 0;
  p.relacher("a");
  assert.deepEqual(msgs, [{ type: "jog_stop" }]);
  assert.equal(p.battementNecessaire(), false);
});
test("mode pas à pas : un pas, aucun jog", () => {
  const { p, msgs } = banc({ modePas: true });
  p.presser("a", Y(-1));
  assert.deepEqual(msgs, [{ type: "pas", axe: "Y", sens: -1, pas_mm: 2.5 }]);
  p.relacher("a");
  assert.equal(msgs.length, 1);
});
test("deux sens opposés : un stop, aucun jog, plus rien tant que tout n'est pas relâché", () => {
  const { p, msgs } = banc();
  p.presser("a", X(1)); msgs.length = 0;
  p.presser("b", X(-1));
  assert.deepEqual(msgs, [{ type: "jog_stop" }]);
  msgs.length = 0;
  p.relacher("a");
  p.presser("c", Y(1));
  assert.deepEqual(msgs.filter((m) => m.type === "jog"), []);
  p.relacher("b"); p.relacher("c"); msgs.length = 0;
  p.presser("d", X(1));
  assert.deepEqual(msgs, [{ type: "jog", axe: "X", sens: 1, niveau: 1 }]);
});
test("un second axe pendant un JOG est ignoré, et le relâcher n'arrête pas le premier", () => {
  const { p, msgs } = banc();
  p.presser("a", X(1)); msgs.length = 0;
  p.presser("b", Y(1));
  p.relacher("b");
  assert.deepEqual(msgs, []);
  assert.equal(p.battementNecessaire(), true);
});
test("maintenir le dosage : message doseur avec le débit affiché", () => {
  const { p, msgs } = banc();
  p.presser("a", L("doseur_maintenu", { tension_v: 6 }));
  assert.deepEqual(msgs, [{ type: "doseur", tension_v: 3.5 }]);
});
test("relâcher le dosage : doseur_stop", () => {
  const { p, msgs } = banc();
  p.presser("a", L("doseur_maintenu")); msgs.length = 0;
  p.relacher("a");
  assert.deepEqual(msgs, [{ type: "doseur_stop" }]);
});
test("dosage_start verrouille : battement nécessaire même touche relâchée", () => {
  const { p, msgs, changes } = banc();
  p.presser("a", L("dosage_start"));
  p.relacher("a");
  assert.deepEqual(msgs, [{ type: "doseur", tension_v: 3.5 }]);
  assert.equal(p.battementNecessaire(), true);
  assert.equal(changes.at(-1).verrouille, true);
});
test("dosage_stop : doseur_stop et déverrouille", () => {
  const { p, msgs, changes } = banc();
  p.presser("a", L("dosage_start")); p.relacher("a"); msgs.length = 0;
  p.presser("b", L("dosage_stop"));
  assert.deepEqual(msgs, [{ type: "doseur_stop" }]);
  assert.equal(p.battementNecessaire(), false);
  assert.equal(changes.at(-1).verrouille, false);
});
test("toutArreter : stop, déverrouille, vide les touches", () => {
  const { p, msgs } = banc();
  p.presser("a", L("dosage_start")); p.presser("b", X(1)); msgs.length = 0;
  p.toutArreter();
  assert.deepEqual(msgs, [{ type: "stop" }]);
  assert.equal(p.battementNecessaire(), false);
});
test("toutArreter sans rien d'actif : n'envoie rien", () => {
  const { p, msgs } = banc();
  p.toutArreter();
  assert.deepEqual(msgs, []);
});
test("retrait : envoyé, refusé pendant un dosage verrouillé", () => {
  const { p, msgs } = banc();
  p.presser("a", L("doseur_retrait"));
  assert.deepEqual(msgs, [{ type: "retrait" }]);
  p.relacher("a");
  p.presser("b", L("dosage_start")); msgs.length = 0;
  p.presser("c", L("doseur_retrait"));
  assert.deepEqual(msgs, []);
});
test("débit + et − : onDebit(+1) et (−1)", () => {
  const { p, debits, msgs } = banc();
  p.presser("a", L("debit_plus")); p.relacher("a");
  p.presser("b", L("debit_moins"));
  assert.deepEqual(debits, [1, -1]);
  assert.deepEqual(msgs, []);
});
test("activer(false) équivaut à toutArreter", () => {
  const { p, msgs } = banc();
  p.presser("a", X(1)); msgs.length = 0;
  p.activer(false);
  assert.deepEqual(msgs, [{ type: "stop" }]);
  p.presser("b", X(1));
  assert.deepEqual(msgs, [{ type: "stop" }]);
});
test("activer(false) répété ou rappelé depuis onChange ne boucle pas et ne signale pas sans changement", () => {
  let appels = 0, p;
  p = creerPilote({
    envoyer: () => {}, getNiveau: () => 0, getPasMm: () => 1, getModePas: () => false, getDebit: () => 3, onDebit: () => {},
    onChange: () => { appels++; p.activer(false); },
  });
  p.activer(false); p.activer(false);
  assert.equal(appels, 0);
  p.activer(true);
  p.activer(false);
  assert.ok(appels <= 2);
});

test("synchroniser : le serveur a coupé le dosage verrouillé (durée maximale) → déverrouillage après 1 s de grâce", () => {
  let t = 0;
  const msgs = [], changes = [];
  const p = creerPilote({
    envoyer: (m) => msgs.push(m), getNiveau: () => 0, getPasMm: () => 1, getModePas: () => false, getDebit: () => 3,
    onDebit: () => {}, onChange: (e) => changes.push(e), horloge: () => t,
  });
  p.activer(true);
  p.presser("a", { action: "dosage_start", params: {} }); p.relacher("a");
  t = 500; p.synchroniser(false);
  assert.equal(p.battementNecessaire(), true);                 // état périmé possible : on attend
  t = 1500; p.synchroniser(true);
  assert.equal(p.battementNecessaire(), true);                 // le serveur dose bien
  p.synchroniser(false);
  assert.equal(p.battementNecessaire(), false);
  assert.equal(changes.at(-1).verrouille, false);
  assert.equal(msgs.filter((m) => m.type === "stop").length, 0);   // le serveur est déjà arrêté : rien à envoyer
});

test("relâcher un JOG pendant un dosage verrouillé n'envoie que jog_stop (le dosage continue)", () => {
  const { p, msgs } = banc();
  p.presser("s", L("dosage_start")); p.relacher("s");
  p.presser("a", X(1)); msgs.length = 0;
  p.relacher("a");
  assert.deepEqual(msgs, [{ type: "jog_stop" }]);
  assert.equal(p.battementNecessaire(), true);
});
test("débit + / − ignoré pendant un dosage verrouillé ou maintenu", () => {
  const { p, debits } = banc();
  p.presser("s", L("dosage_start")); p.relacher("s");
  p.presser("a", L("debit_plus")); p.relacher("a");
  p.presser("b", L("dosage_stop")); p.relacher("b");
  p.presser("m", L("doseur_maintenu"));
  p.presser("c", L("debit_moins")); p.relacher("c");
  assert.deepEqual(debits, []);
  p.relacher("m");
  p.presser("d", L("debit_plus"));
  assert.deepEqual(debits, [1]);
});
test("dosageEnCours reflète verrouillé ou maintenu", () => {
  const { p } = banc();
  assert.equal(p.dosageEnCours(), false);
  p.presser("m", L("doseur_maintenu"));
  assert.equal(p.dosageEnCours(), true);
});

test("onChange donne aussi les liaisons tenues (pour allumer le pavé au clavier)", () => {
  const { p, changes } = banc();
  p.presser("ArrowDown", X(1));
  assert.deepEqual(changes.at(-1).liaisons, [X(1)]);
  p.relacher("ArrowDown");
  assert.deepEqual(changes.at(-1).liaisons, []);
});
