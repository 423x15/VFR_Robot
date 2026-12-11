// Barre d'action du bas de l'Atelier : totaux, sécurité, Essai à blanc, Lancer (confirmation en deux temps), progression.
// Rien ne part au robot sans : robot armé, case « zone dégagée » cochée, et pour Lancer une seconde confirmation.
// Enregistrer dans Recettes : petit formulaire en ligne (nom), jamais de prompt() natif.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { alerteLancer, construireRequete, etatBoutons, libelleProgression, suiteAppuiLancer, signatureProjet, numerosEnvoyes } from "./execution.js";
import { dureeEstimee } from "./modele.js";
import { champImage } from "./projet.js";

const DELAI_CONFIRMATION_MS = 4000;
let essaiReussi = null;              // signature du dernier essai à blanc réussi (survit au changement de page)

export function monterBarre(racine, { projet, store, appeler, getCalibre, getZero = () => true, getVitesseApproche = () => 30, getZDeplacement = () => 0, onVerrou = () => {}, onPosition = () => {} }) {
  const kv = (valeur, libelle, titre) => { const d = el("div", "kv"); const b = el("b", "", valeur); const s = el("span", "", libelle); if (titre) d.title = titre; d.append(b, s); return { d, b }; };
  const nb = kv("0", "elements"), duree = kv("≈ 0 s", "estimated time", "Dispensing plus travel moves (rise/descent and moves between elements); the first move from home and the final return are only partly counted");

  const progression = el("div", "progression"); progression.hidden = true; progression.setAttribute("role", "status");
  const texteProg = el("div", "progression-texte"), jauge = el("div", "jauge"), remplissage = el("div", "jauge-pleine");
  const fermerMsg = el("button", "fermer-msg", "✕"); fermerMsg.type = "button"; fermerMsg.hidden = true;
  fermerMsg.setAttribute("aria-label", "Close message"); fermerMsg.addEventListener("click", () => message("", ""));
  jauge.append(remplissage); progression.append(texteProg, jauge, fermerMsg);

  const securite = el("label", "securite securite-barre");
  const zone = el("input"); zone.type = "checkbox";
  const libelleZone = el("span"); libelleZone.append(el("b", "", "Area clear"), el("small", "", "hand on the emergency stop"));
  securite.append(zone, libelleZone);

  const bouton = (libelle, classe = "btn") => { const b = el("button", classe, libelle); b.type = "button"; return b; };
  const bEnreg = bouton("Save to Recipes"), bEssai = bouton("Dry run"), bLancer = bouton("Run", "btn pri");
  const modif = el("span", "badge b-warn"); modif.hidden = true;
  // Formulaire d'enregistrement (masqué tant qu'on n'a pas cliqué sur « Enregistrer dans Recettes »)
  const enreg = el("form", "enreg"); enreg.hidden = true;
  const champNom = el("input", "val"); champNom.type = "text"; champNom.maxLength = 80; champNom.placeholder = "Recipe name";
  champNom.setAttribute("aria-label", "Recipe name");
  const bOk = bouton("Save", "btn sm pri"), bSous = bouton("Save as", "btn sm"), bFerme = bouton("Cancel", "btn sm");
  bOk.type = "submit"; enreg.append(champNom, bOk, bSous, bFerme);
  // Pourquoi Run est grisé, en clair (pas seulement en infobulle), avec un lien vers l'écran du Banc qui règle le problème.
  const pourquoi = el("div", "alerte warn pourquoi-lancer"); pourquoi.hidden = true; pourquoi.setAttribute("role", "status");
  const pourquoiTexte = el("span", ""), pourquoiLien = el("a", "btn sm");
  pourquoi.append(pourquoiTexte, pourquoiLien);
  racine.replaceChildren(nb.d, duree.d, modif, progression, pourquoi, el("div", "espace"), enreg, securite, bEnreg, bEssai, bLancer);

  let instantaneArme = null, enCoursLocal = false, confirmer = false, minuteur = null, flux = null, verrouAffiche = false, fini = false, suivi = false, pret = false, envoi = false;
  // cordon_actif : le fil d'exécution tourne encore (il survit quelques secondes à ARRÊT, le temps que le robot s'arrête)
  const serveurEnCours = () => { const e = store.courant(); return !!(e && (e.cordon_en_cours || e.cordon_actif)); };
  const enCours = () => enCoursLocal || serveurEnCours();

  function message(texte, type) {
    progression.hidden = !texte;
    progression.className = `progression ${type || ""}`;
    texteProg.textContent = texte;
    jauge.hidden = type !== "cours";
    fermerMsg.hidden = type !== "err";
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
        message(libelleProgression({ index: e.index, total: e.total, kind: e.kind }, numerosEnCours), "cours");
        remplissage.style.width = `${Math.round((e.index / e.total) * 100)}%`;
        const n = numerosEnCours ? numerosEnCours[e.index] : e.index + 1;          // forme en cours (une forme remplie = plusieurs cordons)
        const el_ = projet.etat().elements[n - 1]; if (el_) projet.selectionner(el_.id);
      } else if (e.type === "pos") onPosition([e.x, e.y]);
      else if (e.type === "fin") { if (essaiEnCours) essaiReussi = essaiEnCours; essaiEnCours = null; terminer("Done", "ok"); }
      else if (e.type === "erreur") { essaiEnCours = null; terminer(e.msg, "err"); }
    };
    flux.onerror = () => { /* le serveur ferme le flux à la fin : l'état du serveur (cordon_en_cours) fait foi */ };
  }

  let essaiEnCours = null, numerosEnCours = null;

  function annulerConfirmation() { confirmer = false; clearTimeout(minuteur); bLancer.textContent = "Run"; }

  async function lancer(sansDosage) {
    if (envoi) return;                                      // double clic : une seule requête
    envoi = true; rendre();
    annulerConfirmation();
    fini = false;
    essaiEnCours = sansDosage ? signatureProjet(projet.etat()) : null;
    numerosEnCours = numerosEnvoyes(projet.etat());
    try {
      // Le serveur marque la recette « testée en réel » seulement si ce qui part est exactement ce qui est enregistré.
      const src = !projet.modifie() ? projet.source() : null;
      await appeler("/api/execution", { methode: "POST", corps: construireRequete(projet.etat(), {
        sansDosage, recetteId: src ? src.id : null, recetteVersion: src ? src.version : null }) });
    } catch (e) {
      envoi = false;
      message(e.message || String(e), "err");
      rendre();
      return;
    }
    envoi = false;
    enCoursLocal = true;
    message(sansDosage ? "Dry run started…" : "Starting…", "cours");
    remplissage.style.width = "0%";
    ecouter();
    rendre();
  }

  // ---- Enregistrer dans Recettes
  const corpsRecette = () => {
    const { recette, elements, piece, image_fond } = projet.etat();
    const { vitesse_mm_s, hauteur_mm, hauteur_deplacement_mm, debit_v, duree_point_s, pre_dosage_s, epaisseur_mm = 0 } = recette;
    return { nom: champNom.value.trim(), materiau: recette.materiau || "",
      reglages: { vitesse_mm_s, hauteur_mm, hauteur_deplacement_mm, debit_v, duree_point_s, pre_dosage_s, epaisseur_mm }, elements, piece, ...champImage(image_fond) };
  };
  function ouvrirEnreg() {
    champNom.value = projet.etat().recette.nom || "";
    bOk.textContent = projet.source() ? "Overwrite" : "Save";
    bSous.hidden = !projet.source();
    enreg.hidden = false; racine.classList.add("enregistrement"); champNom.focus();
  }
  function fermerEnreg() { enreg.hidden = true; racine.classList.remove("enregistrement"); }
  async function enregistrer(ecraser) {
    const corps = corpsRecette();
    if (!corps.nom) { message("Give the recipe a name.", "err"); champNom.focus(); return; }
    // anciennes hauteurs en Z absolus pas encore converties : enregistrer les perdrait (remplacées par les valeurs par défaut)
    if (projet.aDesZAbsolus()) { message("This drawing still has old absolute heights: measure the table zero (Bench › Calibration) before saving it.", "err"); return; }
    projet.modifierRecette({ nom: corps.nom });
    const instantane = projet.instantane();                // ce qui part : une retouche pendant l'envoi restera « modifiée »
    try {
      const sauvee = await appeler(ecraser ? `/api/recettes/${projet.source().id}` : "/api/recettes",
        { methode: ecraser ? "PUT" : "POST", corps });
      projet.marquerEnregistre(sauvee.id, sauvee.version, instantane);
      fermerEnreg(); message(`Recipe “${corps.nom}” saved`, "ok"); rendre();
    } catch (e) { message(e.message || String(e), "err"); }
  }
  bEnreg.addEventListener("click", ouvrirEnreg);
  bFerme.addEventListener("click", fermerEnreg);
  bSous.addEventListener("click", () => enregistrer(false));
  enreg.addEventListener("submit", (ev) => { ev.preventDefault(); enregistrer(!!projet.source()); });

  // Appelé par l'Atelier quand on arrive depuis la page Recettes : prépare l'écran, ne lance jamais rien.
  function inviter(action) {
    message(`Recipe opened: tick “Area clear”, then ${action === "simuler" ? "Dry run" : "Run"}.`, "");
    zone.focus();
  }

  bEssai.addEventListener("click", () => lancer(true));
  bLancer.addEventListener("click", () => {
    const suite = suiteAppuiLancer({ armee: confirmer, instantaneArme, instantane: projet.instantane() });
    if (suite === "annuler") { annulerConfirmation(); return; }   // le dessin a changé : il faut reconfirmer
    if (suite === "armer") {                                // premier appui : demander confirmation
      confirmer = true; instantaneArme = projet.instantane(); bLancer.textContent = "Confirm run";
      minuteur = setTimeout(() => { annulerConfirmation(); }, DELAI_CONFIRMATION_MS);
      return;
    }
    lancer(false);
  });
  zone.addEventListener("change", () => { annulerConfirmation(); rendre(); });

  // Mode démo : l'opérateur a confirmé « Zone dégagée » à l'entrée ; tout ce qui n'est pas Lancer / progression disparaît.
  let demo = false;
  const masquables = [nb.d, duree.d, securite, bEnreg, bEssai];      // le formulaire (enreg) et la pastille (modif) ont leur propre logique
  function definirDemo(actif) {
    demo = !!actif;
    if (demo) fermerEnreg();
    zone.checked = demo;
    annulerConfirmation();
    racine.classList.toggle("demo", demo);
    for (const e of masquables) e.hidden = demo;
    rendre();
  }
  const surPiece = () => {
    const e = projet.etat();
    return { zeroManquant: !getZero(), ancienZ: projet.aDesZAbsolus(), ...(e.piece ? { essaiRequis: signatureProjet(e) !== essaiReussi } : {}) };
  };
  const etatLancer = () => etatBoutons({ etatServeur: store.courant(), nbElements: projet.totaux().nb, zoneDegagee: zone.checked,
    enCours: enCours() || envoi, calibre: getCalibre(), ...surPiece() }).lancer;

  function rendre() {
    const t = projet.totaux();
    nb.b.textContent = String(t.nb);
    // une recette sans élément mais avec une image (tout juste créée par Claude) peut être enregistrée après retouche
    const vide = t.nb === 0 && !(projet.source() && projet.etat().image_fond !== null && projet.modifie());
    bEnreg.disabled = vide; bEnreg.title = vide ? "Draw at least one element" : "Save the drawing to the recipes";
    modif.hidden = demo || vide || !projet.modifie();
    modif.textContent = projet.source() ? "Modified" : "Not saved";
    const dureeS = dureeEstimee(projet.etat().elements, projet.etat().recette, getVitesseApproche(), getZDeplacement());
    duree.b.textContent = `≈ ${dureeS < 10 ? decimale(dureeS, 1) : Math.round(dureeS)} s`;
    const marche = enCours() || envoi;
    // Le sondage de l'état peut avoir une seconde de retard : une exécution qu'on vient de voir finir (`fini`) n'est pas
    // « suivie » de nouveau tant que le serveur ne l'a pas déclarée terminée.
    if (!serveurEnCours()) {
      fini = false;
      if (suivi && !enCoursLocal) { suivi = false; message("Run finished", "ok"); }      // flux perdu : l'état fait foi
    }
    if (serveurEnCours() && !flux && !enCoursLocal && !fini) { suivi = true; ecouter(); message("Run in progress…", "cours"); }   // page rechargée en cours d'exécution
    if (enCoursLocal && !serveurEnCours() && store.courant() && !flux) enCoursLocal = false;
    const b = etatBoutons({ etatServeur: store.courant(), nbElements: t.nb, zoneDegagee: zone.checked, enCours: marche, calibre: getCalibre(), ...surPiece() });
    bEssai.disabled = !b.essai.actif; bEssai.title = b.essai.raison || "Same moves, no dispensing at all";
    bLancer.disabled = !b.lancer.actif; bLancer.title = b.lancer.raison || "Runs the drawing on the robot (confirmation required)";
    const a = demo || !progression.hidden ? null : alerteLancer(b.lancer.raison);
    pourquoi.hidden = !a;
    if (a) {
      pourquoiTexte.textContent = a.texte;
      pourquoiLien.hidden = !a.lien;
      if (a.lien) { pourquoiLien.href = a.lien; pourquoiLien.textContent = a.libelleLien; }
    }
    if (!b.lancer.actif && confirmer) annulerConfirmation();
    if (pret && marche !== verrouAffiche) { verrouAffiche = marche; onVerrou(marche); }
    if (!marche && flux && !enCoursLocal) fermerFlux();
  }
  rendre();
  pret = true;                    // le verrou n'est signalé qu'une fois la page entièrement montée
  return { rendre, enCours, inviter, definirDemo, etatLancer, fermer: () => { fermerFlux(); clearTimeout(minuteur); } };
}
