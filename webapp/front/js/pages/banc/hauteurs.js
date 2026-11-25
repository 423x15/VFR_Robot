// Banc › Hauteurs Z : Z de dépôt et Z de déplacement. Sur ce robot Z+ fait DESCENDRE la pointe.
import { el, champNombre } from "../../dom.js";

export function validerHauteurs(zDepot, zDeplacement) {
  if (!Number.isFinite(zDepot) || !Number.isFinite(zDeplacement)) return "Saisir des nombres pour les deux hauteurs.";
  if (zDeplacement >= zDepot) return "Le Z de déplacement doit être plus petit que le Z de dépôt (Z+ fait descendre la pointe).";
  return null;
}

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Hauteurs Z"));
  const deux = el("div", "deux");
  const gauche = el("div", "");
  const droite = el("div", "");
  const depot = champNombre("Z dépôt", "", "mm");
  const deplacement = champNombre("Z déplacement", "", "mm");
  const btnLire = el("button", "btn sm", "Lire Z sur le robot"); btnLire.type = "button";
  const btnSauver = el("button", "btn sm pri", "Enregistrer"); btnSauver.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnLire, btnSauver);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  gauche.append(depot.ligne, deplacement.ligne, actions, msg);

  droite.append(el("div", "hint", "Profil de hauteur"));
  const seg = el("div", "seg"); seg.style.margin = "6px 0 8px";
  const plan = el("button", "on", "Plan unique");
  const objet = el("button", "", "Selon l'objet"); objet.disabled = true;
  const variable = el("button", "", "Variable"); variable.disabled = true;
  seg.append(plan, objet, variable);
  droite.append(seg, el("p", "hint", "Aujourd'hui, un seul plan de dépose. Les profils suivants viendront avec les pièces 3D."));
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
  }).catch((e) => montrer(e.message));

  btnLire.addEventListener("click", async () => {
    try {
      const p = await appeler("/api/robot/position");
      if (p.erreur || typeof p.z_mm !== "number") throw new Error("Position du robot illisible : " + (p.erreur || "pas de Z"));
      depot.champ.value = p.z_mm;
      montrer("Z lu sur le robot : " + p.z_mm + " mm (non enregistré).", true);
    } catch (e) { montrer(e.message); }
  });

  btnSauver.addEventListener("click", async () => {
    const zd = parseFloat(depot.champ.value), zp = parseFloat(deplacement.champ.value);
    const erreur = validerHauteurs(zd, zp);
    if (erreur) { montrer(erreur); return; }
    try {
      await appeler("/api/config", { methode: "PUT", corps: { z_depot_mm: zd, z_deplacement_mm: zp } });
      montrer("Hauteurs enregistrées.", true);
    } catch (e) { montrer(e.message); }
  });
  return () => {};
}
