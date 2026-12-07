// Banc › Calibration : relevé de trois coins du plateau. Un clic sur un coin ouvre une étape guidée avec le pavé de
// déplacement : on amène la pointe au coin, AU CONTACT du plateau, puis « Record corner » : X, Y et Z. Les trois Z donnent le
// zéro du plateau (un plan, services/plateau.py) : les hauteurs de l'Atelier se règlent ensuite en mm au-dessus du plateau.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { monterPave } from "../manuel/pave.js";
import { monterAnimationZero } from "./animation-zero.js";

export const NOMS_COINS = ["arriere_gauche", "arriere_droit", "avant_gauche"];
const LIBELLES = { arriere_gauche: "Rear-left corner", arriere_droit: "Rear-right corner", avant_gauche: "Front-left corner" };
const CONSIGNES = { arriere_gauche: "rear-left", arriere_droit: "rear-right", avant_gauche: "front-left" };

const coinValide = (c) => Array.isArray(c) && [2, 3].includes(c.length) && c.every((v) => typeof v === "number" && Number.isFinite(v));

export function coinsComplets(coins) {
  return NOMS_COINS.every((n) => coinValide(coins[n]));
}

export const INCLINAISON_ALERTE_MM = 1;
// État affiché : dimensions, et zéro du plateau mesuré (inclinaison) ou non.
export function resumeCalibration(c, inclinaison = null) {
  if (!c) return { texte: "No calibration saved", niveau: "warn" };
  const dims = `Table calibrated · ${decimale(c.largeur_mm)} × ${decimale(c.profondeur_mm)} mm`;
  if (!c.plan_z || !Number.isFinite(inclinaison)) {
    return { texte: `${dims} · table zero not measured: record the corners again with the tip touching the table`, niveau: "warn" };
  }
  const penche = inclinaison > INCLINAISON_ALERTE_MM;
  return { texte: `${dims} · table zero measured · tilt ${decimale(inclinaison, 2)} mm over the table` +
    (penche ? ": check that the table is level and that the tip touched it at each corner" : ""), niveau: penche ? "warn" : "ok" };
}

// Position du robot -> coin à enregistrer (X, Y et Z : pointe au contact du plateau). Rien n'est enregistré si illisible.
export function positionCoin(p) {
  if (!p || p.erreur || !Number.isFinite(p.x_mm) || !Number.isFinite(p.y_mm) || !Number.isFinite(p.z_mm)) {
    return { erreur: "Robot position unreadable: " + ((p && p.erreur) || "X/Y/Z missing") };
  }
  if (p.perime) return { erreur: "The robot is still moving: wait for it to stop, then record the corner." };
  return { xyz: [p.x_mm, p.y_mm, p.z_mm] };
}

// Coins de la calibration enregistrée (relus du serveur) : affichés au chargement de la page, au lieu de « not recorded ».
export function coinsEnregistres(c) {
  const brut = (c && c.coins_robot) || {};
  const sortie = {};
  for (const n of NOMS_COINS) if (coinValide(brut[n])) sortie[n] = brut[n];
  return sortie;
}

export function texteCoin(xyz) {
  return `X ${decimale(xyz[0])}  Y ${decimale(xyz[1])}` + (xyz.length > 2 ? `  Z ${decimale(xyz[2], 2)}` : "");
}

export function consigneCoin(nom) {
  const c = CONSIGNES[nom];
  return c ? `Move the tip to the ${c} corner, then lower it until it just touches the table (1 mm steps, then 0.1 mm: ` +
    "a sheet of paper should just drag). Press Record corner." : "";
}

export function monter(conteneur, { appeler, store }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Calibration"));
  const etat = el("div", "alerte warn"); etat.style.marginBottom = "12px";
  const aide = el("p", "", "At each of the three corners, lower the needle until it touches the table: X, Y and Z are recorded. " +
    "Z sets the table zero, so you can then set heights in mm. Measure again after changing the needle.");
  aide.className = "consigne-zero";
  const scene = el("div", "animation-zero"); scene.setAttribute("aria-label", "Animation: the needle touches the table at each corner");
  const coins = {};
  const valeurs = {};                       // nom du coin -> span de sa valeur
  let ouverte = null;                       // { nom, pave, zone } : étape en cours (une seule à la fois)

  const fermerEtape = () => { if (ouverte) { ouverte.pave.demonter(); ouverte.zone.remove(); ouverte = null; animation.montrerCoin(null); } };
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
      animation.montrerCoin(nom);
      annuler.addEventListener("click", fermerEtape);
      enregistrer.addEventListener("click", async () => {
        try {
          const p = await appeler("/api/robot/position");          // position fraîche : le Z du coin fait le zéro du plateau
          const r = positionCoin(p);
          if (r.erreur) throw new Error(r.erreur);
          coins[nom] = r.xyz;
          valeur.textContent = texteCoin(r.xyz); valeur.className = "mono";
          fermerEtape(); maj(); montrer("");
        } catch (e) { montrer(e.message); }
      });
    });
    ligne.append(b, valeur);
    valeurs[nom] = valeur;
    return ligne;
  });
  const btnAppliquer = el("button", "btn sm pri", "Apply calibration"); btnAppliquer.type = "button"; btnAppliquer.disabled = true;
  const btnSupprimer = el("button", "btn sm", "Delete"); btnSupprimer.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnAppliquer, btnSupprimer);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  carte.append(etat, aide, scene, ...lignes, actions, msg);
  conteneur.replaceChildren(carte);

  const maj = () => { btnAppliquer.disabled = !coinsComplets(coins); };
  const montrer = (texte, ok = false) => { msg.textContent = texte || ""; msg.className = "alerte " + (ok ? "ok" : "err"); msg.style.display = texte ? "" : "none"; };
  const afficherEtat = (c, inclinaison) => { const r = resumeCalibration(c, inclinaison); etat.textContent = r.texte; etat.className = "alerte " + r.niveau; };
  const relire = () => appeler("/api/calibration").then((r) => { afficherEtat(r.calibration, r.inclinaison_mm); return r; });
  // Coins déjà enregistrés (config.json, gardés après un redémarrage) : affichés et repris, un seul coin peut être refait.
  const afficherEnregistres = (c) => {
    const enr = coinsEnregistres(c);
    for (const n of NOMS_COINS) {
      if (enr[n]) { coins[n] = [...enr[n]]; valeurs[n].textContent = texteCoin(enr[n]); valeurs[n].className = "mono"; }
    }
    maj();
  };

  relire().then((r) => afficherEnregistres(r.calibration)).catch((e) => montrer(e.message));
  btnAppliquer.addEventListener("click", async () => {
    try { await appeler("/api/calibration", { methode: "POST", corps: { coins } }); await relire(); montrer("Calibration and table zero saved.", true); }
    catch (e) { montrer(e.message); }
  });
  btnSupprimer.addEventListener("click", async () => {
    if (!confirm("Delete the saved calibration? Paths will go back to the old frame (X/Y mirrors).")) return;
    try { await appeler("/api/calibration", { methode: "DELETE" }); afficherEtat(null); montrer("Calibration deleted.", true);
      for (const n of NOMS_COINS) { delete coins[n]; valeurs[n].textContent = "not recorded"; valeurs[n].className = "mono hint"; }
      maj(); }
    catch (e) { montrer(e.message); }
  });
  let dims = { largeur: 300, profondeur: 300 };
  appeler("/api/calibration").then((r) => { if (r.calibration) dims = { largeur: r.calibration.largeur_mm, profondeur: r.calibration.profondeur_mm }; }).catch(() => {});
  const animation = monterAnimationZero(scene, { appeler, getDimensions: () => dims });
  return () => { fermerEtape(); animation.demonter(); };
}
