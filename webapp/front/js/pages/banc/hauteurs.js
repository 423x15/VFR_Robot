// Banc › Hauteurs et vitesses : valeurs PAR DÉFAUT du Workshop (modifiables par recette et par élément).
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

// Position du robot -> Z à reprendre dans un champ. Rien n'est repris si Z est illisible.
export function zDepuisPosition(p) {
  if (!p || p.erreur || !Number.isFinite(p.z_mm)) return { erreur: "Robot position unreadable: " + ((p && p.erreur) || "no Z") };
  return { z: p.z_mm };
}

function bloc(titre, ...contenu) {
  const b = el("section", "bloc-reglages");
  b.append(el("h4", "", titre), ...contenu);
  return b;
}

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Heights and speeds"));
  carte.append(el("p", "hint", "Defaults: these values are the starting point for new drawings. " +
    "You can change them for each recipe and each element in the Workshop."));

  const deplacement = champNombre("Travel Z", "", "mm");
  const vitesse = champNombre("Travel speed", "", "mm/s");
  const depot = champNombre("Dispense Z", "", "mm");
  const travail = champNombre("Default work speed", "", "mm/s", "1");
  const avance = champNombre("Dispense lead time", "", "s", "0.05");

  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  const montrer = (texte, ok = false) => {
    msg.textContent = texte || "";
    msg.className = "alerte " + (ok ? "ok" : "err");
    msg.style.display = texte ? "" : "none";
  };
  // Un bouton « Read from the robot » par Z : remplit seulement le champ voisin (rien n'est enregistré tout seul).
  const lireDepuisRobot = (champ, nom) => {
    const b = el("button", "btn sm", "Read from the robot"); b.type = "button";
    b.addEventListener("click", async () => {
      try {
        const r = zDepuisPosition(await appeler("/api/robot/position"));
        if (r.erreur) throw new Error(r.erreur);
        champ.champ.value = r.z;
        montrer(`${nom} read from the robot: ${r.z} mm (not saved yet).`, true);
      } catch (e) { montrer(e.message); }
    });
    const rangee = el("div", "lire-z"); rangee.append(b);      // sous le champ, alignée à droite
    return rangee;
  };
  const lireDeplacement = lireDepuisRobot(deplacement, "Travel Z");
  const lireDepot = lireDepuisRobot(depot, "Dispense Z");

  const aide = (t) => el("p", "hint", t);
  const blocDeplacement = bloc("Travel (between elements)",
    deplacement.ligne, lireDeplacement, aide("Tip height while moving between elements. Z+ lowers the tip, so this is the smaller value."),
    vitesse.ligne, aide("Robot speed between elements: approach, Z moves and “Go home”."));
  const blocDepot = bloc("Dispensing (new drawings)",
    depot.ligne, lireDepot, aide("Tip height while dispensing."),
    travail.ligne, aide("Speed while dispensing a bead. Each recipe or element can override it."),
    avance.ligne, aide("How long the dispenser runs before the robot starts a bead (0 to 2 s). " +
      "Lower it if the product comes out too early; it depends on the product (stored with the material)."));

  const btnSauver = el("button", "btn sm pri", "Save"); btnSauver.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnSauver);
  carte.append(blocDeplacement, blocDepot, actions, msg);
  conteneur.replaceChildren(carte);

  appeler("/api/config").then((c) => {
    depot.champ.value = c.z_depot_mm; deplacement.champ.value = c.z_deplacement_mm;
    vitesse.champ.value = c.vitesse_approche_mm_s;
    travail.champ.value = c.vitesse_avance_mm_s;
    avance.champ.value = (c.materiau && c.materiau.pre_dosage_s) ?? c.pre_dosage_s ?? 0.2;
  }).catch((e) => montrer(e.message));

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
