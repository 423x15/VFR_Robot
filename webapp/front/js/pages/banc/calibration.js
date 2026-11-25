// Banc › Calibration : relevé de trois coins du plateau (le robot est amené aux coins depuis l'écran Manuel).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";

export const NOMS_COINS = ["arriere_gauche", "arriere_droit", "avant_gauche"];
const LIBELLES = { arriere_gauche: "Coin arrière-gauche", arriere_droit: "Coin arrière-droit", avant_gauche: "Coin avant-gauche" };

export function coinsComplets(coins) {
  return NOMS_COINS.every((n) => Array.isArray(coins[n]) && coins[n].length === 2 && coins[n].every((v) => typeof v === "number" && Number.isFinite(v)));
}

export function resumeCalibration(c) {
  if (!c) return "Aucune calibration enregistrée";
  return `Plateau calibré · ${decimale(c.largeur_mm)} × ${decimale(c.profondeur_mm)} mm`;
}

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Calibration"));
  const etat = el("div", "alerte warn"); etat.style.marginBottom = "12px";
  const aide = el("p", "hint");
  aide.append("Amener la pointe sur chaque coin avec l'écran ");
  const lienManuel = el("a", "", "Manuel"); lienManuel.href = "#/manuel"; aide.append(lienManuel,
    " (écran en construction : en attendant, utiliser l'ancienne page de calibration ci-dessous), puis relever le coin ici.");
  const coins = {};
  const lignes = NOMS_COINS.map((nom) => {
    const ligne = el("div", "champ");
    const valeur = el("span", "mono hint", "non relevé");
    const b = el("button", "btn sm", LIBELLES[nom]); b.type = "button";
    b.addEventListener("click", async () => {
      try {
        const p = await appeler("/api/robot/position");
        if (p.erreur || typeof p.x_mm !== "number" || typeof p.y_mm !== "number") throw new Error("Position du robot illisible : " + (p.erreur || "X/Y absents"));
        coins[nom] = [p.x_mm, p.y_mm];
        valeur.textContent = `X ${decimale(p.x_mm)}  Y ${decimale(p.y_mm)}`;
        maj(); montrer("");
      } catch (e) { montrer(e.message); }
    });
    ligne.append(b, valeur);
    return ligne;
  });
  const btnAppliquer = el("button", "btn sm pri", "Appliquer la calibration"); btnAppliquer.type = "button"; btnAppliquer.disabled = true;
  const btnSupprimer = el("button", "btn sm", "Supprimer"); btnSupprimer.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnAppliquer, btnSupprimer);
  const lienAncien = el("p", "hint");
  const a = el("a", "", "Assistant de calibration (ancienne page, avec l'essai en « L » à blanc)"); a.href = "/calibration.html";
  lienAncien.append(a);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  carte.append(etat, aide, ...lignes, actions, lienAncien, msg);
  conteneur.replaceChildren(carte);

  const maj = () => { btnAppliquer.disabled = !coinsComplets(coins); };
  const montrer = (texte, ok = false) => { msg.textContent = texte || ""; msg.className = "alerte " + (ok ? "ok" : "err"); msg.style.display = texte ? "" : "none"; };
  const afficherEtat = (c) => { etat.textContent = resumeCalibration(c); etat.className = "alerte " + (c ? "ok" : "warn"); };

  appeler("/api/calibration").then((r) => afficherEtat(r.calibration)).catch((e) => montrer(e.message));
  btnAppliquer.addEventListener("click", async () => {
    try { afficherEtat(await appeler("/api/calibration", { methode: "POST", corps: { coins } })); montrer("Calibration enregistrée.", true); }
    catch (e) { montrer(e.message); }
  });
  btnSupprimer.addEventListener("click", async () => {
    if (!confirm("Supprimer la calibration enregistrée ? Les tracés reviendront à l'ancien repère (miroirs X/Y).")) return;
    try { await appeler("/api/calibration", { methode: "DELETE" }); afficherEtat(null); montrer("Calibration supprimée.", true); }
    catch (e) { montrer(e.message); }
  });
  return () => {};
}
