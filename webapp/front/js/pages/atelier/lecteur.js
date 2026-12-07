// Lecteur sous la vue 3D : l'aiguille parcourt le trajet prévu reçu du serveur (déplacements compris). Rien ne bouge
// en vrai. La boucle d'animation ne tourne que pendant la lecture.
import { el } from "../../dom.js";
import { profilAiguille, dureeTotale, positionA, instantDuRefus, libelleInstant } from "./aiguille3d.js";

const VITESSES = [1, 4, 16];

// montrer(position | null, profil) : place l'aiguille dans la vue ; position = {u, v, h, raison, …} en repère plateau.
// onInstant(instant) : à chaque image (révélation des cordons).
export function monterLecteur(conteneur, { montrer, onInstant = () => {} }) {
  let trajet = [], refus = [], info = null, instant = 0, vitesse = 1, boucle = 0, avant = 0;
  const racine = el("div", "lecteur");
  const bLire = el("button", "btn sm pri", "Play"); bLire.type = "button";
  const vitesses = VITESSES.map((v) => { const b = el("button", "btn sm", `×${v}`); b.type = "button"; b.addEventListener("click", () => { vitesse = v; afficher(); }); return b; });
  const curseur = el("input"); curseur.type = "range"; curseur.min = "0"; curseur.max = "1000"; curseur.step = "1";
  curseur.setAttribute("aria-label", "Position along the planned path");
  const etat = el("span", "instant");
  const commandes = el("div", "commandes"); commandes.append(bLire, ...vitesses, curseur, etat);
  const defaut = el("div", "alerte warn", "Default needle: set yours in Bench");
  const liste = el("div", "liste-refus");
  const note = el("p", "hint", "Preview of the planned path. Press Play: the beads appear as the needle lays them.");
  racine.append(commandes, defaut, liste, note);
  conteneur.append(racine);

  const arreter = () => { cancelAnimationFrame(boucle); boucle = 0; bLire.textContent = "Play"; };
  function afficher() {
    const total = dureeTotale(trajet), p = positionA(trajet, instant);
    bLire.disabled = curseur.disabled = !p;
    vitesses.forEach((b, i) => { b.classList.toggle("on", VITESSES[i] === vitesse); b.setAttribute("aria-pressed", String(VITESSES[i] === vitesse)); });
    curseur.value = String(total > 0 ? Math.round((instant / total) * 1000) : 0);
    etat.textContent = p && p.raison ? `${libelleInstant(p)} · ${p.raison}` : libelleInstant(p);
    etat.classList.toggle("refuse", !!(p && p.raison));
    defaut.hidden = !info || info.enregistree;
    montrer(info ? p : null, info ? profilAiguille(info.aiguille) : null);
    onInstant(instant);
  }
  function avancer(maintenant) {
    const total = dureeTotale(trajet);
    instant = Math.min(total, instant + Math.min(0.25, (maintenant - avant) / 1000) * vitesse); avant = maintenant;
    if (instant >= total) arreter(); else boucle = requestAnimationFrame(avancer);
    afficher();
  }
  bLire.addEventListener("click", () => {
    if (boucle) { arreter(); return; }
    if (instant >= dureeTotale(trajet)) instant = 0;
    bLire.textContent = "Pause"; avant = performance.now(); boucle = requestAnimationFrame(avancer);
  });
  curseur.addEventListener("input", () => { arreter(); instant = (Number(curseur.value) / 1000) * dureeTotale(trajet); afficher(); });

  function listerRefus() {
    liste.replaceChildren(...refus.flatMap((r) => {
      const t = instantDuRefus(trajet, r);
      if (t === null) return [];                                   // tracé pas encore validé : il n'est pas dans le trajet
      const b = el("button", "btn sm refus", `Element ${r.element}: ${r.raison}`); b.type = "button";
      b.addEventListener("click", () => { arreter(); instant = t; afficher(); });
      return [b];
    }));
  }

  return {
    // Un nouveau trajet (dessin, pose ou aiguille changés) arrête la lecture.
    rendre(nouveauTrajet, nouveauxRefus, nouvelleInfo) {
      info = nouvelleInfo;
      if (nouveauTrajet !== trajet) { arreter(); trajet = nouveauTrajet; instant = Math.min(instant, dureeTotale(trajet)); }
      refus = nouveauxRefus; listerRefus(); afficher();
    },
    // texte sous la vue (écart de la pointe, pièce supposée à la position affichée…)
    note(texte) { note.textContent = texte; },
    demonter() { arreter(); racine.remove(); },
  };
}
