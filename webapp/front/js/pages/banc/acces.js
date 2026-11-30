// Banc › Accès : état du code PIN et déconnexion de cet appareil.
import { el } from "../../dom.js";

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Access"));
  const etat = el("div", "alerte warn", "…");
  const b = el("button", "btn sm", "Sign out this device"); b.type = "button"; b.style.marginTop = "12px";
  const aide = el("p", "hint", "The PIN code is set when the server starts (VFR_PIN variable). The list of connected devices will come with the iPad finishing touches.");
  aide.style.marginTop = "12px";
  carte.append(etat, b, aide);
  conteneur.replaceChildren(carte);

  appeler("/api/etat").then((e) => {
    etat.className = "alerte " + (e.pin_actif ? "ok" : "warn");
    etat.textContent = e.pin_actif ? "PIN code active: every device must enter it." : "No PIN code: open access (local use only).";
  }).catch((e) => { etat.className = "alerte err"; etat.textContent = e.message; });
  b.addEventListener("click", async () => {
    try { await appeler("/api/logout", { methode: "POST" }); } catch (e) { /* session déjà perdue */ }
    location.href = "/app/public/login.html";
  });
  return () => {};
}
