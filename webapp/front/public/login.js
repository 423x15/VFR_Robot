import { messageDepuisReponse } from "./login-message.js";
import { themeInitial, appliquerTheme } from "./theme.js";

appliquerTheme(themeInitial());

const champ = document.getElementById("pin");
const message = document.getElementById("message");
const bouton = document.getElementById("entrer");

async function entrer() {
  message.textContent = "";
  bouton.disabled = true;
  try {
    let statut = 0, corps = null;
    try {
      const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" },
                                            body: JSON.stringify({ pin: champ.value.trim() }) });
      statut = r.status;
      try { corps = await r.json(); } catch (e) { /* pas de JSON */ }
      if (r.ok) { location.href = "/app/"; return; }
    } catch (e) { /* serveur injoignable : statut reste à 0 */ }
    message.textContent = messageDepuisReponse(statut, corps);
    champ.select();
  } finally {
    bouton.disabled = false;
  }
}

bouton.addEventListener("click", entrer);
champ.addEventListener("keydown", (e) => { if (e.key === "Enter") entrer(); });
