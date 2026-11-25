import test from "node:test";
import assert from "node:assert/strict";
import { creerLiaison } from "../js/pages/manuel/liaison.js";

class FauxWS {
  static dernier = null;
  constructor(url) { this.url = url; this.readyState = 0; this.envoyes = []; this.ferme = false; FauxWS.dernier = this; }
  send(t) { this.envoyes.push(t); }
  close() { this.ferme = true; }
  ouvrir() { this.readyState = 1; this.onopen && this.onopen(); }
  recevoir(t) { this.onmessage && this.onmessage({ data: t }); }
  couper() { this.readyState = 3; this.onclose && this.onclose(); }
}
const creer = (o = {}) => creerLiaison({ url: "ws://x/ws/manuel", WebSocketImpl: FauxWS, ...o });

test("envoyer sans ouverture renvoie false sans rien lever", () => {
  const l = creer();
  assert.equal(l.envoyer({ type: "stop" }), false);
  assert.deepEqual(FauxWS.dernier.envoyes, []);
});
test("envoyer après ouverture : JSON envoyé", () => {
  const l = creer(); FauxWS.dernier.ouvrir();
  assert.equal(l.envoyer({ type: "stop" }), true);
  assert.deepEqual(FauxWS.dernier.envoyes, ['{"type":"stop"}']);
});
test("les messages etat et erreur sont routés", () => {
  const etats = [], erreurs = [];
  creer({ onEtat: (m) => etats.push(m), onErreur: (t) => erreurs.push(t) });
  FauxWS.dernier.recevoir('{"type":"etat","doseur":null}');
  FauxWS.dernier.recevoir('{"type":"erreur","msg":"non armé"}');
  assert.equal(etats.length, 1);
  assert.deepEqual(erreurs, ["non armé"]);
});
test("un message illisible est ignoré sans exception", () => {
  creer({ onEtat: () => assert.fail() });
  FauxWS.dernier.recevoir("pas du json");
});
test("fermer appelle close ; la fermeture distante appelle onFermee", () => {
  let fermee = 0;
  const l = creer({ onFermee: () => fermee++ });
  l.fermer();
  assert.equal(FauxWS.dernier.ferme, true);
  FauxWS.dernier.couper();
  assert.equal(fermee, 1);
  assert.equal(l.ouverte(), false);
});
