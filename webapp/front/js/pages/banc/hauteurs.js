// Banc › Hauteurs et vitesses : Z de dépôt, Z de déplacement, vitesse de déplacement entre les éléments.
// Sur ce robot Z+ fait DESCENDRE la pointe.
import { el, champNombre } from "../../dom.js";

export const VITESSE_DEPLACEMENT_MAX = 100;     // mm/s, même limite de prudence que le serveur (services/robot.py)

export function validerVitesseDeplacement(v) {
  if (!Number.isFinite(v)) return "Enter a number for the travel speed.";
  if (v < 1 || v > VITESSE_DEPLACEMENT_MAX) return `The travel speed must be between 1 and ${VITESSE_DEPLACEMENT_MAX} mm/s.`;
  return null;
}

export function validerHauteurs(zDepot, zDeplacement) {
  if (!Number.isFinite(zDepot) || !Number.isFinite(zDeplacement)) return "Enter numbers for both heights.";
  if (zDeplacement >= zDepot) return "The travel Z must be smaller than the dispense Z (Z+ lowers the tip).";
  return null;
}

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Heights and travel speed"));
  const deux = el("div", "deux");
  const gauche = el("div", "");
  const droite = el("div", "");
  const depot = champNombre("Dispense Z", "", "mm");
  const deplacement = champNombre("Travel Z", "", "mm");
  const vitesse = champNombre("Travel speed", "", "mm/s");
  const btnLire = el("button", "btn sm", "Read Z from the robot"); btnLire.type = "button";
  const btnSauver = el("button", "btn sm pri", "Save"); btnSauver.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnLire, btnSauver);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  gauche.append(depot.ligne, deplacement.ligne, vitesse.ligne,
    el("p", "hint", "Travel speed: robot speed between dispensing moves (approach to each element, Z up and down moves, " +
      "“Go home”). The dispensing speed of a bead is set in the Workshop."),
    actions, msg);

  droite.append(el("div", "hint", "Height profile"));
  const seg = el("div", "seg"); seg.style.margin = "6px 0 8px";
  const plan = el("button", "on", "Single plane");
  const objet = el("button", "", "By object"); objet.disabled = true;
  const variable = el("button", "", "Variable"); variable.disabled = true;
  seg.append(plan, objet, variable);
  droite.append(seg, el("p", "hint", "For now, a single dispensing plane. More profiles will come with 3D parts."));
  deux.append(gauche, droite);
  carte.append(deux);
  conteneur.replaceChildren(carte);

  const montrer = (texte, ok = false) => {
    msg.textContent = texte || "";
    msg.className = "alerte " + (ok ? "ok" : "err");
    msg.style.display = texte ? "" : "none";
  };

  appeler("/api/config").then((c) => {
    depot.champ.value = c.z_depot_mm; deplacement.champ.value = c.z_deplacement_mm;
    vitesse.champ.value = c.vitesse_approche_mm_s;
  }).catch((e) => montrer(e.message));

  btnLire.addEventListener("click", async () => {
    try {
      const p = await appeler("/api/robot/position");
      if (p.erreur || typeof p.z_mm !== "number") throw new Error("Robot position unreadable: " + (p.erreur || "no Z"));
      depot.champ.value = p.z_mm;
      montrer("Z read from the robot: " + p.z_mm + " mm (not saved).", true);
    } catch (e) { montrer(e.message); }
  });

  btnSauver.addEventListener("click", async () => {
    const zd = parseFloat(depot.champ.value), zp = parseFloat(deplacement.champ.value);
    const erreur = validerHauteurs(zd, zp);
    if (erreur) { montrer(erreur); return; }
    const v = parseFloat(vitesse.champ.value), erreurV = validerVitesseDeplacement(v);
    if (erreurV) { montrer(erreurV); return; }
    try {
      await appeler("/api/config", { methode: "PUT", corps: { z_depot_mm: zd, z_deplacement_mm: zp, vitesse_approche_mm_s: v } });
      montrer("Heights and travel speed saved (used as defaults in the Workshop).", true);
    } catch (e) { montrer(e.message); }
  });
  return () => {};
}
