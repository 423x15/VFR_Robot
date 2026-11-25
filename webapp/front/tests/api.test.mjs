import test from "node:test";
import assert from "node:assert/strict";
import { appeler, ErreurApi } from "../js/api.js";

const reponse = (statut, corps) => async () => ({ ok: statut >= 200 && statut < 300, status: statut, json: async () => corps });

test("succès : renvoie le JSON", async () => {
  assert.deepEqual(await appeler("/x", {}, reponse(200, { a: 1 })), { a: 1 });
});
test("POST : méthode et corps JSON transmis", async () => {
  let vu;
  await appeler("/x", { methode: "POST", corps: { n: 2 } }, async (url, opt) => { vu = opt; return { ok: true, status: 200, json: async () => ({}) }; });
  assert.equal(vu.method, "POST");
  assert.equal(vu.body, JSON.stringify({ n: 2 }));
  assert.equal(vu.headers["Content-Type"], "application/json");
});
test("409 avec detail : le message est le detail", async () => {
  await assert.rejects(appeler("/x", {}, reponse(409, { detail: "x" })), (e) => {
    assert.ok(e instanceof ErreurApi);
    assert.equal(e.message, "x");
    assert.equal(e.statut, 409);
    return true;
  });
});
test("422 pydantic : les messages de la liste detail sont réunis", async () => {
  const detail = [{ msg: "valeur trop grande" }, { msg: "champ requis" }];
  await assert.rejects(appeler("/x", {}, reponse(422, { detail })), (e) => {
    assert.match(e.message, /valeur trop grande/);
    assert.match(e.message, /champ requis/);
    return true;
  });
});
test("fetch qui lève : code reseau avec une aide", async () => {
  await assert.rejects(appeler("/x", {}, async () => { throw new TypeError("Failed to fetch"); }), (e) => {
    assert.equal(e.code, "reseau");
    assert.equal(e.message, "Serveur injoignable");
    assert.ok(e.aide && e.aide.length > 10);
    return true;
  });
});
test("401 : code acces", async () => {
  await assert.rejects(appeler("/x", {}, reponse(401, { detail: "code PIN requis" })), (e) => e.code === "acces");
});
test("réponse sans JSON : message par défaut avec le statut", async () => {
  const sansJson = async () => ({ ok: false, status: 500, json: async () => { throw new Error("pas de json"); } });
  await assert.rejects(appeler("/x", {}, sansJson), (e) => /500/.test(e.message));
});

test("délai dépassé : code reseau, la requête est annulée", async () => {
  let signalVu;
  const jamais = (url, opt) => new Promise((_, rejeter) => {
    signalVu = opt.signal;
    opt.signal.addEventListener("abort", () => rejeter(new DOMException("annulé", "AbortError")));
  });
  await assert.rejects(appeler("/x", { delaiMs: 20 }, jamais), (e) => e.code === "reseau");
  assert.equal(signalVu.aborted, true);
});
