import test from "node:test";
import assert from "node:assert/strict";
import { messageDepuisReponse } from "../public/login-message.js";

test("429 : trop d'essais", () => assert.match(messageDepuisReponse(429, { detail: "x" }), /essais/));
test("401 : code incorrect", () => assert.match(messageDepuisReponse(401, { detail: "code incorrect" }), /Code incorrect/));
test("statut 0 (réseau) : serveur injoignable", () => assert.match(messageDepuisReponse(0, null), /Serveur injoignable/));
test("autre erreur : detail du serveur", () => assert.equal(messageDepuisReponse(500, { detail: "boum" }), "boum"));
test("autre erreur sans corps : statut", () => assert.equal(messageDepuisReponse(500, null), "Erreur 500"));
