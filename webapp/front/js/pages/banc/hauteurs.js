// Banc › Hauteurs et vitesses : valeurs PAR DÉFAUT du Workshop (modifiables par recette et par élément).
// Hauteurs en mm au-dessus de la surface (zéro du plateau mesuré à la calibration) : le serveur en déduit les Z du robot.
import { el, champNombre } from "../../dom.js";

export const VITESSE_DEPLACEMENT_MAX = 100;     // mm/s, même limite de prudence que le serveur (services/robot.py)

export function validerVitesseDeplacement(v) {
  if (!Number.isFinite(v)) return "Enter a number for the travel speed.";
  if (v < 1 || v > VITESSE_DEPLACEMENT_MAX) return `The travel speed must be between 1 and ${VITESSE_DEPLACEMENT_MAX} mm/s.`;
  return null;
}

export function validerHauteurs(hDepot, hDeplacement) {
  if (!Number.isFinite(hDepot) || !Number.isFinite(hDeplacement)) return "Enter numbers for both heights.";
  if (hDepot < 0.2 || hDepot > 100) return "The dispense height must be between 0.2 and 100 mm.";
  if (hDeplacement <= hDepot || hDeplacement > 100) return "The travel height must be above the dispense height (at most 100 mm).";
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

  const deplacement = champNombre("Travel height", "", "mm");
  const vitesse = champNombre("Travel speed", "", "mm/s");
  const depot = champNombre("Dispense height", "", "mm");
  const travail = champNombre("Default work speed", "", "mm/s", "1");
  const avance = champNombre("Dispense lead time", "", "s", "0.05");

  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  const montrer = (texte, ok = false) => {
    msg.textContent = texte || "";
    msg.className = "alerte " + (ok ? "ok" : "err");
    msg.style.display = texte ? "" : "none";
  };

  const aide = (t) => el("p", "hint", t);
  const blocDeplacement = bloc("Travel (between elements)",
    deplacement.ligne, aide("Tip height while moving between elements, above the highest point (table, part thickness or 3D part)."),
    vitesse.ligne, aide("Robot speed between elements: approach, Z moves and “Go home”."));
  const blocDepot = bloc("Dispensing (new drawings)",
    depot.ligne, aide("Gap between the tip and the surface while dispensing (needs the table zero: Bench › Calibration)."),
    travail.ligne, aide("Speed while dispensing a bead. Each recipe or element can override it."),
    avance.ligne, aide("How long the dispenser runs before the robot starts a bead (0 to 2 s). " +
      "Lower it if the product comes out too early; it depends on the product (stored with the material)."));

  const btnSauver = el("button", "btn sm pri", "Save"); btnSauver.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnSauver);
  carte.append(blocDeplacement, blocDepot, actions, msg);
  conteneur.replaceChildren(carte);

  appeler("/api/config").then((c) => {
    depot.champ.value = c.hauteur_depot_mm; deplacement.champ.value = c.hauteur_deplacement_mm;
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
      await appeler("/api/config", { methode: "PUT", corps: { hauteur_depot_mm: zd, hauteur_deplacement_mm: zp, vitesse_approche_mm_s: v, vitesse_avance_mm_s: vt,
        materiau: { pre_dosage_s: lead } } });
      montrer("Heights, speeds and dispense lead time saved (used as defaults in the Workshop).", true);
    } catch (e) { montrer(e.message); }
  });
  return () => {};
}
