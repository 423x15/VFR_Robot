import test from "node:test";
import assert from "node:assert/strict";
import { messageDepuisReponse } from "../public/login-message.js";

test("429 : trop d'essais", () => assert.match(messageDepuisReponse(429, { detail: "x" }), /attempts/));
test("401 : code incorrect", () => assert.match(messageDepuisReponse(401, { detail: "code incorrect" }), /Wrong code/));
test("statut 0 (réseau) : serveur injoignable", () => assert.match(messageDepuisReponse(0, null), /Server unreachable/));
test("autre erreur : detail du serveur", () => assert.equal(messageDepuisReponse(500, { detail: "boum" }), "boum"));
test("autre erreur sans corps : statut", () => assert.equal(messageDepuisReponse(500, null), "Error 500"));
