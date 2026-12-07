// « Set height » : le robot vient au-dessus du point le plus haut de la pièce, tout en haut de sa course ; l'opérateur
// descend la pointe, vérifie à l'œil, enregistre. Rien ne bouge sans « Area clear ».
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { monterPave } from "../manuel/pave.js";
import { zDepuisPosition } from "../banc/hauteurs.js";
import { raisonBloquee, attendreFinMouvement } from "./assistant-z.js";
import { pointHautPiece } from "./piece.js";
import { z0DepuisDefaut, refusEnregistrement, approcheDefaut, refusAiguille, etatSauvegarde } from "./relief-plateau.js";

export function monterReglageHauteur(conteneur, { store, appeler, projet, getCalibre, getDefaut, onFermer }) {
  let enCours = false, demonte = false, arrive = "";          // arrive = pose pour laquelle le robot est au point haut
  const racine = el("div", "bloc assistant");
  const bFermer = el("button", "btn sm", "✕ Close"); bFermer.type = "button"; bFermer.setAttribute("aria-label", "Close the height setting");
  const entete = el("div", "entete-el"); entete.append(el("h4", "", "Set height"), bFermer);
  const aide = el("p", "hint", "The robot comes above the highest point of the part. Lower the tip to the dispensing gap, check by eye, then save.");
  const bAller = el("button", "btn pri", "Go above the highest point"), bDefaut = el("button", "btn sm", ""), bSauver = el("button", "btn", "Looks good: save height");
  for (const b of [bAller, bDefaut, bSauver]) b.type = "button";
  const aideSauver = el("p", "hint"); aideSauver.hidden = true;
  const msg = el("div", "alerte"); msg.hidden = true; msg.setAttribute("role", "status");
  const zonePave = el("div", "zone-pave");
  racine.append(entete, aide, bAller, bDefaut, msg, zonePave, bSauver, aideSauver);
  conteneur.append(racine);
  let pave = null;
  pave = monterPave(zonePave, { store, axes: "z", onPosition: () => { if (pave) majSauver(); } });
  racine.insertBefore(pave.caseZone, bAller);
  pave.caseZone.addEventListener("change", () => rendre());

  const montrer = (texte, genre = "ok") => { msg.hidden = !texte; msg.textContent = texte || ""; msg.className = "alerte " + genre; };
  const cle = () => { const p = projet.etat().piece; return p ? JSON.stringify([p.id, p.pose]) : ""; };
  const proposition = () => { const p = projet.etat().piece; return p ? approcheDefaut(z0DepuisDefaut(getDefaut(), p.hauteur_max), p.marge) : null; };

  async function aller(z, texte) {
    const p = projet.etat().piece;
    const raison = raisonBloquee(store.courant(), getCalibre(), pave.zoneLibre());
    if (!p || enCours) return;
    if (raison) { montrer(raison, "warn"); return; }
    const [u, v] = pointHautPiece(p), pose = cle();
    enCours = true; montrer("The robot is moving…", "warn"); rendre();
    try {
      await appeler("/api/aller-a", { methode: "POST", corps: { u, v, hauteur_deplacement_mm: z } });
      const fin = await attendreFinMouvement(() => appeler("/robot/etat"));
      if (demonte) return;
      if (!fin.ok) throw new Error(fin.erreur);
      arrive = pose; montrer(texte);
    } catch (e) { arrive = ""; if (!demonte) montrer(e.message || String(e), "err"); }
    finally { enCours = false; if (!demonte) rendre(); }
  }

  async function sauver() {
    const p = projet.etat().piece;
    if (!p || enCours || arrive !== cle()) return;
    try {
      const z = zDepuisPosition(pave.position() || await appeler("/api/robot/position"));
      if (demonte) return;
      if (z.erreur) throw new Error(z.erreur);
      const aiguille = await appeler("/api/aiguille");             // celle qui est montée au moment où l'on enregistre
      if (demonte) return;
      const refus = refusAiguille(aiguille) || refusEnregistrement(z.z, p.marge);
      if (refus) { montrer(refus, "err"); return; }
      projet.confirmerHauteur(z.z, aiguille.empreinte);
      await appeler("/api/config", { methode: "PUT", corps: { z_plateau_aiguille: Math.round((z.z + p.hauteur_max) * 100) / 100 } });
      if (!demonte) montrer(`Height saved: Z ${decimale(z.z, 2)} mm above the highest point. Close, then do a dry run.`);
    } catch (e) { if (!demonte) montrer(e.message || String(e), "err"); }
    if (!demonte) rendre();
  }

  function majSauver() {
    const p = projet.etat().piece;
    if (demonte || !p) return;
    const position = pave.position();
    const e = etatSauvegarde({ ici: arrive === cle(), enCours, z: position ? position.z_mm : null, marge: p.marge });
    bSauver.disabled = !e.actif; bSauver.className = e.actif ? "btn pri" : "btn";
    aideSauver.textContent = e.aide; aideSauver.hidden = !e.aide;
  }

  function rendre() {
    if (demonte) return;
    if (!projet.etat().piece) { onFermer(); return; }
    const raison = raisonBloquee(store.courant(), getCalibre(), pave.zoneLibre()), ici = arrive === cle(), z = proposition();
    bAller.disabled = enCours || !!raison;
    bDefaut.hidden = z === null; bDefaut.disabled = enCours || !!raison || !ici;
    bDefaut.textContent = z === null ? "" : `Approach last needle setting (Z ${decimale(z, 1)})`;
    bDefaut.title = "Stops one safety margin above the last saved needle height: finish by hand and check by eye.";
    majSauver();
    if (!enCours && (msg.hidden || msg.classList.contains("warn"))) montrer(raison || "", "warn");
  }

  bFermer.addEventListener("click", () => onFermer());
  bAller.addEventListener("click", () => aller(0, "Above the highest point. Lower the tip with ▼ Down."));
  bDefaut.addEventListener("click", () => aller(proposition(), "Stopped one safety margin above the last needle setting. Lower the tip the rest of the way by hand."));
  bSauver.addEventListener("click", sauver);
  rendre();
  return { rendre, demonter() { demonte = true; pave.demonter(); racine.remove(); } };
}
