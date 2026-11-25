import test from "node:test";
import assert from "node:assert/strict";
import { resoudreTheme, basculer, appliquerTheme, themeInitial } from "../public/theme.js";

const faux = (valeur) => ({ getItem: () => valeur, setItem(k, v) { this.ecrit = [k, v]; } });
const media = (sombre) => () => ({ matches: sombre });

test("systeme sombre donne dark", () => assert.equal(resoudreTheme("systeme", true), "dark"));
test("preference clair l'emporte sur un systeme sombre", () => assert.equal(resoudreTheme("clair", true), "light"));
test("sans preference ni systeme sombre : light", () => assert.equal(resoudreTheme(null, false), "light"));
test("basculer alterne les deux thèmes", () => {
  assert.equal(basculer("light"), "dark");
  assert.equal(basculer("dark"), "light");
});
test("themeInitial lit la valeur mémorisée", () => assert.equal(themeInitial(faux("dark"), media(false)), "dark"));
test("themeInitial suit le système sans valeur mémorisée", () => assert.equal(themeInitial(faux(null), media(true)), "dark"));
test("une valeur mémorisée invalide est ignorée", () => assert.equal(themeInitial(faux("rose"), media(false)), "light"));
test("appliquerTheme pose data-theme et mémorise sous vfr.theme", () => {
  const doc = { documentElement: { dataset: {} } };
  const st = faux(null);
  appliquerTheme("dark", doc, st);
  assert.equal(doc.documentElement.dataset.theme, "dark");
  assert.deepEqual(st.ecrit, ["vfr.theme", "dark"]);
});
