// Banc › Accès : état du code PIN et déconnexion de cet appareil.
import { el } from "../../dom.js";

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Accès"));
  const etat = el("div", "alerte warn", "…");
  const b = el("button", "btn sm", "Déconnecter cet appareil"); b.type = "button"; b.style.marginTop = "12px";
  const aide = el("p", "hint", "Le code PIN se règle au lancement du serveur (variable VFR_PIN). La liste des appareils connectés viendra avec les finitions iPad.");
  aide.style.marginTop = "12px";
  carte.append(etat, b, aide);
  conteneur.replaceChildren(carte);

  appeler("/api/etat").then((e) => {
    etat.className = "alerte " + (e.pin_actif ? "ok" : "warn");
    etat.textContent = e.pin_actif ? "Code PIN actif : chaque appareil doit le saisir." : "Aucun code PIN : accès libre (usage local uniquement).";
  }).catch((e) => { etat.className = "alerte err"; etat.textContent = e.message; });
  b.addEventListener("click", async () => {
    try { await appeler("/api/logout", { methode: "POST" }); } catch (e) { /* session déjà perdue */ }
    location.href = "/app/public/login.html";
  });
  return () => {};
}
