import test from "node:test";
import assert from "node:assert/strict";
import { alerteVersion, VERSION_API } from "../js/version.js";

test("serveur à jour : rien ; serveur ancien (champ absent ou plus petit) : message", () => {
  assert.equal(alerteVersion({ version_api: VERSION_API }), null);
  assert.equal(alerteVersion(null), null);
  assert.match(alerteVersion({ robot: {} }), /out of date/);
  assert.match(alerteVersion({ version_api: VERSION_API - 1 }), /out of date/);
});
