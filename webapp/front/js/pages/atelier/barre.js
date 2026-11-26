// Barre d'action du bas de l'Atelier : totaux, sécurité, Essai à blanc, Lancer (confirmation en deux temps), progression.
// Rien ne part au robot sans : robot armé, case « zone dégagée » cochée, et pour Lancer une seconde confirmation.
// Enregistrer dans Recettes reste inactif (écran Recettes = plan suivant).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { construireRequete, etatBoutons, libelleProgression } from "./execution.js";

const DELAI_CONFIRMATION_MS = 4000;

export function monterBarre(racine, { projet, store, appeler, getCalibre, onVerrou = () => {}, onPosition = () => {} }) {
  const kv = (valeur, libelle, titre) => { const d = el("div", "kv"); const b = el("b", "", valeur); const s = el("span", "", libelle); if (titre) d.title = titre; d.append(b, s); return { d, b }; };
  const nb = kv("0", "éléments"), duree = kv("≈ 0 s", "durée estimée", "Estimation hors déplacements à vide");

  const progression = el("div", "progression"); progression.hidden = true; progression.setAttribute("role", "status");
  const texteProg = el("div", "progression-texte"), jauge = el("div", "jauge"), remplissage = el("div", "jauge-pleine");
  jauge.append(remplissage); progression.append(texteProg, jauge);

  const securite = el("label", "securite securite-barre");
  const zone = el("input"); zone.type = "checkbox";
  const libelleZone = el("span"); libelleZone.append(el("b", "", "Zone dégagée"), el("small", "", "main sur l'arrêt d'urgence"));
  securite.append(zone, libelleZone);

  const bouton = (libelle, classe = "btn") => { const b = el("button", classe, libelle); b.type = "button"; return b; };
  const bEnreg = bouton("Enregistrer dans Recettes"), bEssai = bouton("Essai à blanc"), bLancer = bouton("Lancer", "btn pri");
  bEnreg.disabled = true; bEnreg.title = "Disponible avec l'écran Recettes";
  racine.replaceChildren(nb.d, duree.d, progression, el("div", "espace"), securite, bEnreg, bEssai, bLancer);

  let enCoursLocal = false, confirmer = false, minuteur = null, flux = null, verrouAffiche = false, fini = false, suivi = false, pret = false, envoi = false;
  // cordon_actif : le fil d'exécution tourne encore (il survit quelques secondes à ARRÊT, le temps que le robot s'arrête)
  const serveurEnCours = () => { const e = store.courant(); return !!(e && (e.cordon_en_cours || e.cordon_actif)); };
  const enCours = () => enCoursLocal || serveurEnCours();

  function message(texte, type) {
    progression.hidden = !texte;
    progression.className = `progression ${type || ""}`;
    texteProg.textContent = texte;
    jauge.hidden = type !== "cours";
  }

  function fermerFlux() { if (flux) { flux.close(); flux = null; } }
  function terminer(texte, type) {
    fermerFlux(); enCoursLocal = false; fini = true; suivi = false; onPosition(null);
    message(texte, type);
    rendre();
  }

  function ecouter() {
    fermerFlux();
    flux = new EventSource("/api/events");
    flux.onmessage = (m) => {
      let e; try { e = JSON.parse(m.data); } catch (_) { return; }
      if (e.type === "element") {
        onPosition(null);                     // la position estimée du cordon précédent n'a plus cours : on reprend la position lue
        message(libelleProgression({ index: e.index, total: e.total, kind: e.kind }), "cours");
        remplissage.style.width = `${Math.round((e.index / e.total) * 100)}%`;
        const el_ = projet.etat().elements[e.index]; if (el_) projet.selectionner(el_.id);
      } else if (e.type === "pos") onPosition([e.x, e.y]);
      else if (e.type === "fin") terminer("Terminé", "ok");
      else if (e.type === "erreur") terminer(e.msg, "err");
    };
    flux.onerror = () => { /* le serveur ferme le flux à la fin : l'état du serveur (cordon_en_cours) fait foi */ };
  }

  function annulerConfirmation() { confirmer = false; clearTimeout(minuteur); bLancer.textContent = "Lancer"; }

  async function lancer(sansDosage) {
    if (envoi) return;                                      // double clic : une seule requête
    envoi = true; rendre();
    annulerConfirmation();
    fini = false;
    try {
      await appeler("/api/execution", { methode: "POST", corps: construireRequete(projet.etat(), { sansDosage }) });
    } catch (e) {
      envoi = false;
      message(e.message || String(e), "err");
      rendre();
      return;
    }
    envoi = false;
    enCoursLocal = true;
    message(sansDosage ? "Essai à blanc lancé…" : "Lancement…", "cours");
    remplissage.style.width = "0%";
    ecouter();
    rendre();
  }

  bEssai.addEventListener("click", () => lancer(true));
  bLancer.addEventListener("click", () => {
    if (!confirmer) {                                       // premier appui : demander confirmation
      confirmer = true; bLancer.textContent = "Confirmer le lancement";
      minuteur = setTimeout(() => { annulerConfirmation(); }, DELAI_CONFIRMATION_MS);
      return;
    }
    lancer(false);
  });
  zone.addEventListener("change", () => { annulerConfirmation(); rendre(); });

  function rendre() {
    const t = projet.totaux();
    nb.b.textContent = String(t.nb);
    duree.b.textContent = `≈ ${t.duree_s < 10 ? decimale(t.duree_s, 1) : Math.round(t.duree_s)} s`;
    const marche = enCours() || envoi;
    // Le sondage de l'état peut avoir une seconde de retard : une exécution qu'on vient de voir finir (`fini`) n'est pas
    // « suivie » de nouveau tant que le serveur ne l'a pas déclarée terminée.
    if (!serveurEnCours()) {
      fini = false;
      if (suivi && !enCoursLocal) { suivi = false; message("Exécution terminée", "ok"); }      // flux perdu : l'état fait foi
    }
    if (serveurEnCours() && !flux && !enCoursLocal && !fini) { suivi = true; ecouter(); message("Exécution en cours…", "cours"); }   // page rechargée en cours d'exécution
    if (enCoursLocal && !serveurEnCours() && store.courant() && !flux) enCoursLocal = false;
    const b = etatBoutons({ etatServeur: store.courant(), nbElements: t.nb, zoneDegagee: zone.checked, enCours: marche, calibre: getCalibre() });
    bEssai.disabled = !b.essai.actif; bEssai.title = b.essai.raison || "Mêmes mouvements, sans aucun dosage";
    bLancer.disabled = !b.lancer.actif; bLancer.title = b.lancer.raison || "Lance le dessin sur le robot (confirmation demandée)";
    if (!b.lancer.actif && confirmer) annulerConfirmation();
    if (pret && marche !== verrouAffiche) { verrouAffiche = marche; onVerrou(marche); }
    if (!marche && flux && !enCoursLocal) fermerFlux();
  }
  rendre();
  pret = true;                    // le verrou n'est signalé qu'une fois la page entièrement montée
  return { rendre, enCours, fermer: () => { fermerFlux(); clearTimeout(minuteur); } };
}
