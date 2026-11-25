// Thème clair / sombre. Fonctions pures : le document, le stockage et matchMedia sont injectés (testables sans navigateur).
const CLE = "vfr.theme";

export function resoudreTheme(preference, systemeSombre) {
  if (preference === "clair") return "light";
  if (preference === "sombre") return "dark";
  return systemeSombre ? "dark" : "light";
}

export function basculer(courant) {
  return courant === "dark" ? "light" : "dark";
}

export function themeInitial(stockage = globalThis.localStorage, matchMedia = globalThis.matchMedia) {
  let memorise = null;
  try { memorise = stockage.getItem(CLE); } catch (e) { /* stockage indisponible */ }
  if (memorise === "light" || memorise === "dark") return memorise;
  const sombre = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  return resoudreTheme("systeme", sombre);
}

export function appliquerTheme(theme, doc = globalThis.document, stockage = globalThis.localStorage) {
  doc.documentElement.dataset.theme = theme;
  try { stockage.setItem(CLE, theme); } catch (e) { /* mode privé : on garde le thème pour la session */ }
}
