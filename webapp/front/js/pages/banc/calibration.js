// Banc › Calibration : relevé de trois coins du plateau (le robot est amené aux coins depuis l'écran Manuel).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";

export const NOMS_COINS = ["arriere_gauche", "arriere_droit", "avant_gauche"];
const LIBELLES = { arriere_gauche: "Rear-left corner", arriere_droit: "Rear-right corner", avant_gauche: "Front-left corner" };

export function coinsComplets(coins) {
  return NOMS_COINS.every((n) => Array.isArray(coins[n]) && coins[n].length === 2 && coins[n].every((v) => typeof v === "number" && Number.isFinite(v)));
}

export function resumeCalibration(c) {
  if (!c) return "No calibration saved";
  return `Table calibrated · ${decimale(c.largeur_mm)} × ${decimale(c.profondeur_mm)} mm`;
}

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Calibration"));
  const etat = el("div", "alerte warn"); etat.style.marginBottom = "12px";
  const aide = el("p", "hint");
  aide.append("Bring the tip to each corner using the ");
  const lienManuel = el("a", "", "Manual"); lienManuel.href = "#/manuel"; aide.append(lienManuel,
    " screen (slow speed, step by step), then record the corner here.");
  const coins = {};
  const lignes = NOMS_COINS.map((nom) => {
    const ligne = el("div", "champ");
    const valeur = el("span", "mono hint", "not recorded");
    const b = el("button", "btn sm", LIBELLES[nom]); b.type = "button";
    b.addEventListener("click", async () => {
      try {
        const p = await appeler("/api/robot/position");
        if (p.erreur || typeof p.x_mm !== "number" || typeof p.y_mm !== "number") throw new Error("Robot position unreadable: " + (p.erreur || "X/Y missing"));
        coins[nom] = [p.x_mm, p.y_mm];
        valeur.textContent = `X ${decimale(p.x_mm)}  Y ${decimale(p.y_mm)}`;
        maj(); montrer("");
      } catch (e) { montrer(e.message); }
    });
    ligne.append(b, valeur);
    return ligne;
  });
  const btnAppliquer = el("button", "btn sm pri", "Apply calibration"); btnAppliquer.type = "button"; btnAppliquer.disabled = true;
  const btnSupprimer = el("button", "btn sm", "Delete"); btnSupprimer.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnAppliquer, btnSupprimer);
  const lienAncien = el("p", "hint");
  const a = el("a", "", "Calibration assistant (old page, with the dry “L” test)"); a.href = "/calibration.html";
  lienAncien.append(a);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  carte.append(etat, aide, ...lignes, actions, lienAncien, msg);
  conteneur.replaceChildren(carte);

  const maj = () => { btnAppliquer.disabled = !coinsComplets(coins); };
  const montrer = (texte, ok = false) => { msg.textContent = texte || ""; msg.className = "alerte " + (ok ? "ok" : "err"); msg.style.display = texte ? "" : "none"; };
  const afficherEtat = (c) => { etat.textContent = resumeCalibration(c); etat.className = "alerte " + (c ? "ok" : "warn"); };

  appeler("/api/calibration").then((r) => afficherEtat(r.calibration)).catch((e) => montrer(e.message));
  btnAppliquer.addEventListener("click", async () => {
    try { afficherEtat(await appeler("/api/calibration", { methode: "POST", corps: { coins } })); montrer("Calibration saved.", true); }
    catch (e) { montrer(e.message); }
  });
  btnSupprimer.addEventListener("click", async () => {
    if (!confirm("Delete the saved calibration? Paths will go back to the old frame (X/Y mirrors).")) return;
    try { await appeler("/api/calibration", { methode: "DELETE" }); afficherEtat(null); montrer("Calibration deleted.", true); }
    catch (e) { montrer(e.message); }
  });
  return () => {};
}
