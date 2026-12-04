// Banc › Aiguille : forme de l'aiguille, du cône et du corps du doseur. La même forme sert à la vue 3D et aux refus.
import { el, champNombre } from "../../dom.js";
import { COTES, validerAiguille, profilAiguille, contourProfil } from "../atelier/aiguille3d.js";

const SVG = "http://www.w3.org/2000/svg";
function dessiner(svg, a) {
  const profil = profilAiguille(a), hauteur = profil[profil.length - 1][1], demi = Math.max(...profil.map((p) => p[0]));
  const marge = Math.max(hauteur, 2 * demi) * 0.06;
  svg.setAttribute("viewBox", `${-demi - marge} ${-marge} ${2 * (demi + marge)} ${hauteur + 2 * marge}`);
  const forme = document.createElementNS(SVG, "polygon");
  forme.setAttribute("points", contourProfil(profil).map(([r, z]) => `${r},${hauteur - z}`).join(" "));
  svg.replaceChildren(forme);
}

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Needle"));
  carte.append(el("p", "hint", "The shape from the tip upwards, all round. It is drawn in the 3D view and used to refuse collisions. " +
    "Widen the body to include a bracket or cables."));
  const etat = el("div", "alerte warn", "Default needle: set yours in Bench"); etat.hidden = true;
  const champs = Object.fromEntries(COTES.map(([cle, nom]) => [cle, champNombre(nom, "", "mm")]));
  const formulaire = el("div", "bloc-reglages");
  formulaire.append(...Object.values(champs).map((c) => c.ligne));
  const svg = document.createElementNS(SVG, "svg"); svg.setAttribute("class", "profil-aiguille"); svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Needle side view");
  const deux = el("div", "aiguille-deux"); deux.append(formulaire, svg);
  const bSauver = el("button", "btn sm pri", "Save"); bSauver.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px"; actions.append(bSauver);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px"; msg.setAttribute("role", "status");
  const montrer = (texte, ok = false) => {
    msg.textContent = texte || ""; msg.className = "alerte " + (ok ? "ok" : "err"); msg.style.display = texte ? "" : "none";
  };
  carte.append(etat, deux, actions, msg);
  conteneur.replaceChildren(carte);

  const lire = () => Object.fromEntries(COTES.map(([cle]) => [cle, parseFloat(champs[cle].champ.value)]));
  formulaire.addEventListener("input", () => { const a = lire(), erreur = validerAiguille(a); montrer(erreur); if (!erreur) dessiner(svg, a); });

  appeler("/api/aiguille").then((r) => {
    for (const [cle] of COTES) champs[cle].champ.value = r.aiguille[cle];
    etat.hidden = r.enregistree; dessiner(svg, r.aiguille);
  }).catch((e) => montrer(e.message));

  bSauver.addEventListener("click", async () => {
    const a = lire(), erreur = validerAiguille(a);
    if (erreur) { montrer(erreur); return; }
    try {
      await appeler("/api/config", { methode: "PUT", corps: { aiguille: a } });
      etat.hidden = true; montrer("Needle saved. If it changed, set the part height again.", true);
    } catch (e) { montrer(e.message); }
  });
  return () => {};
}
