// Banc › Calibration : relevé de trois coins du plateau. Un clic sur un coin ouvre une étape guidée avec le pavé de
// déplacement : on amène la pointe au coin avec les flèches, puis « Record corner » (aucun aller-retour vers Manuel).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { monterPave } from "../manuel/pave.js";

export const NOMS_COINS = ["arriere_gauche", "arriere_droit", "avant_gauche"];
const LIBELLES = { arriere_gauche: "Rear-left corner", arriere_droit: "Rear-right corner", avant_gauche: "Front-left corner" };
const CONSIGNES = { arriere_gauche: "rear-left", arriere_droit: "rear-right", avant_gauche: "front-left" };

export function coinsComplets(coins) {
  return NOMS_COINS.every((n) => Array.isArray(coins[n]) && coins[n].length === 2 && coins[n].every((v) => typeof v === "number" && Number.isFinite(v)));
}

export function resumeCalibration(c) {
  if (!c) return "No calibration saved";
  return `Table calibrated · ${decimale(c.largeur_mm)} × ${decimale(c.profondeur_mm)} mm`;
}

// Position du robot -> coin à enregistrer. Rien n'est enregistré si X/Y sont illisibles.
export function positionCoin(p) {
  if (!p || p.erreur || !Number.isFinite(p.x_mm) || !Number.isFinite(p.y_mm)) {
    return { erreur: "Robot position unreadable: " + ((p && p.erreur) || "X/Y missing") };
  }
  return { xy: [p.x_mm, p.y_mm] };
}

export function consigneCoin(nom) {
  const c = CONSIGNES[nom];
  return c ? `Move the tip to the ${c} corner with the arrows, then press Record corner.` : "";
}

export function monter(conteneur, { appeler, store }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Calibration"));
  const etat = el("div", "alerte warn"); etat.style.marginBottom = "12px";
  const aide = el("p", "hint", "Click a corner, bring the tip to it with the arrows, then record it. Do the three corners, then apply.");
  const coins = {};
  let ouverte = null;                       // { nom, pave, zone } : étape en cours (une seule à la fois)

  const fermerEtape = () => { if (ouverte) { ouverte.pave.demonter(); ouverte.zone.remove(); ouverte = null; } };
  const lignes = NOMS_COINS.map((nom) => {
    const ligne = el("div", "champ");
    const valeur = el("span", "mono hint", "not recorded");
    const b = el("button", "btn sm", LIBELLES[nom]); b.type = "button";
    const zone = el("div", "etape-coin"); zone.style.cssText = "grid-column:1/-1;margin:8px 0 12px";
    b.addEventListener("click", () => {
      const etaitOuverte = ouverte && ouverte.nom === nom;
      fermerEtape();
      if (etaitOuverte) return;
      montrer("");
      const consigne = el("p", "hint", consigneCoin(nom));
      const enregistrer = el("button", "btn sm pri", "Record corner"); enregistrer.type = "button";
      const annuler = el("button", "btn sm", "Cancel"); annuler.type = "button";
      const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
      actions.append(enregistrer, annuler);
      zone.replaceChildren(consigne);
      const pave = monterPave(zone, { store });
      zone.append(actions);
      ligne.after(zone);
      ouverte = { nom, pave, zone };
      annuler.addEventListener("click", fermerEtape);
      enregistrer.addEventListener("click", async () => {
        try {
          const p = pave.position() || await appeler("/api/robot/position");
          const r = positionCoin(p);
          if (r.erreur) throw new Error(r.erreur);
          coins[nom] = r.xy;
          valeur.textContent = `X ${decimale(r.xy[0])}  Y ${decimale(r.xy[1])}`;
          fermerEtape(); maj(); montrer("");
        } catch (e) { montrer(e.message); }
      });
    });
    ligne.append(b, valeur);
    return ligne;
  });
  const btnAppliquer = el("button", "btn sm pri", "Apply calibration"); btnAppliquer.type = "button"; btnAppliquer.disabled = true;
  const btnSupprimer = el("button", "btn sm", "Delete"); btnSupprimer.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnAppliquer, btnSupprimer);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  carte.append(etat, aide, ...lignes, actions, msg);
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
  return () => fermerEtape();
}
