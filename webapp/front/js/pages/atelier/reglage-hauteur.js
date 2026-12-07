// « Check at the highest point » (pièce STL) : contrôle visuel, plus un réglage. Le robot vient au-dessus du point le plus haut
// de la pièce à la hauteur de déplacement, puis descend à la hauteur de dépôt CALCULÉE par le serveur (zéro du plateau + relief).
// L'opérateur vérifie à l'œil que la pièce est bien là où le dessin la place. Rien n'est enregistré. Rien ne bouge sans « Area clear ».
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { monterPave } from "../manuel/pave.js";
import { raisonBloquee, attendreFinMouvement } from "./assistant-z.js";
import { pointHautPiece } from "./piece.js";
import { surfaceEnvoyee } from "./execution.js";

export function monterReglageHauteur(conteneur, { store, appeler, projet, getCalibre, onFermer }) {
  let enCours = false, demonte = false;
  const racine = el("div", "bloc assistant");
  const bFermer = el("button", "btn sm", "✕ Close"); bFermer.type = "button"; bFermer.setAttribute("aria-label", "Close the check");
  const entete = el("div", "entete-el"); entete.append(el("h4", "", "Check at the highest point"), bFermer);
  const aide = el("p", "hint", "The robot comes above the highest point of the part, then down to the dispense height. " +
    "Check by eye that the gap looks right: if not, the part is not where the drawing places it.");
  const bAller = el("button", "btn pri", "Go to the highest point"); bAller.type = "button";
  const msg = el("div", "alerte"); msg.hidden = true; msg.setAttribute("role", "status");
  const zonePave = el("div", "zone-pave");
  racine.append(entete, aide, bAller, msg, zonePave);
  conteneur.append(racine);
  const pave = monterPave(zonePave, { store, axes: "z" });
  racine.insertBefore(pave.caseZone, bAller);
  pave.caseZone.addEventListener("change", () => rendre());

  const montrer = (texte, genre = "ok") => { msg.hidden = !texte; msg.textContent = texte || ""; msg.className = "alerte " + genre; };

  async function aller() {
    const etat = projet.etat(), p = etat.piece;
    const raison = raisonBloquee(store.courant(), getCalibre(), pave.zoneLibre());
    if (!p || enCours) return;
    if (raison) { montrer(raison, "warn"); return; }
    const [u, v] = pointHautPiece(p), surface = surfaceEnvoyee(etat), h = etat.recette.hauteur_mm;
    enCours = true; montrer("The robot is moving…", "warn"); rendre();
    try {
      for (const corps of [{ hauteur_deplacement_mm: etat.recette.hauteur_deplacement_mm }, { hauteur_mm: h }]) {
        await appeler("/api/aller-a", { methode: "POST", corps: { u, v, ...surface, ...corps } });
        const fin = await attendreFinMouvement(() => appeler("/robot/etat"));
        if (demonte) return;
        if (!fin.ok) throw new Error(fin.erreur);
      }
      montrer(`The tip should be ${decimale(h, 1)} mm above the top of the part. Raise it with ▲ Up before closing.`);
    } catch (e) { if (!demonte) montrer(e.message || String(e), "err"); }
    finally { enCours = false; if (!demonte) rendre(); }
  }

  function rendre() {
    if (demonte) return;
    if (!projet.etat().piece) { onFermer(); return; }
    const raison = raisonBloquee(store.courant(), getCalibre(), pave.zoneLibre());
    bAller.disabled = enCours || !!raison;
    if (!enCours && (msg.hidden || msg.classList.contains("warn"))) montrer(raison || "", "warn");
  }

  bFermer.addEventListener("click", () => onFermer());
  bAller.addEventListener("click", aller);
  rendre();
  return { rendre, demonter() { demonte = true; pave.demonter(); racine.remove(); } };
}
