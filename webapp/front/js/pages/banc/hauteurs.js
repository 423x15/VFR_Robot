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
  const avance = champNombre("Dispense lead time", "", "s", "0.05");
  const travail = champNombre("Default work speed", "", "mm/s", "1");
  const btnLire = el("button", "btn sm", "Read Z from the robot"); btnLire.type = "button";
  const btnSauver = el("button", "btn sm pri", "Save"); btnSauver.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnLire, btnSauver);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  gauche.append(depot.ligne, deplacement.ligne, vitesse.ligne, travail.ligne, avance.ligne,
    el("p", "hint", "Default work speed: starting speed of bead dispensing for a new drawing in the Workshop (each recipe or element can override it)."),
    el("p", "hint", "Dispense lead time: how long the dispenser runs before the robot starts a bead (0 to 2 s). " +
      "Lower it if the product comes out too early; it depends on the product (stored with the material)."),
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
    travail.champ.value = c.vitesse_avance_mm_s;
    avance.champ.value = (c.materiau && c.materiau.pre_dosage_s) ?? c.pre_dosage_s ?? 0.2;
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
    const vt = parseFloat(travail.champ.value), erreurT = validerVitesseDeplacement(vt);
    if (erreurT) { montrer(erreurT.replace("travel speed", "work speed")); return; }
    const lead = parseFloat(avance.champ.value);
    if (!Number.isFinite(lead) || lead < 0 || lead > 2) { montrer("The dispense lead time must be between 0 and 2 s."); return; }
    try {
      await appeler("/api/config", { methode: "PUT", corps: { z_depot_mm: zd, z_deplacement_mm: zp, vitesse_approche_mm_s: v, vitesse_avance_mm_s: vt,
        materiau: { pre_dosage_s: lead } } });
      montrer("Heights, speeds and dispense lead time saved (used as defaults in the Workshop).", true);
    } catch (e) { montrer(e.message); }
  });
  return () => {};
}
