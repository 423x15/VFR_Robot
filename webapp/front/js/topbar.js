// Barre du haut : logo, navigation, états robot/doseur, position, thème, ARRÊT (toujours visible).
import { PAGES, hashPour } from "./router.js";
import { badgesDepuis } from "./etat.js";
import { decimale } from "./format.js";

const LIBELLES = { atelier: "Atelier", manuel: "Manuel", recettes: "Recettes", banc: "Banc" };

export function formaterPosition(pos) {
  if (!pos) return "X —  Y —  Z —";
  return `X ${decimale(pos.x_mm)}  Y ${decimale(pos.y_mm)}  Z ${decimale(pos.z_mm)}`;
}

function el(tag, classe, texte) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

export const estToucheArret = (e) => e.code === "Escape";

const LIBELLE_HOME = "⌂ Go home";
const DELAI_CONFIRMATION_MS = 6000;

// Pourquoi « Go home » est indisponible (texte pour l'infobulle), ou "" s'il est possible. Logique pure, testée.
export function raisonHomeImpossible(etat) {
  if (!etat) return "Serveur injoignable";
  if (!etat.robot || !etat.robot.connecte) return "Robot déconnecté";
  if (etat.cordon_en_cours || etat.cordon_actif) return "Un tracé est en cours : utiliser ARRÊT d'abord";
  return "";
}

// Message du bandeau après un ARRÊT : accusé en cas de succès, rappel de l'arrêt matériel en cas d'échec.
export function messageArret(erreur) {
  return erreur ? "ARRÊT non confirmé par le serveur : " + erreur.message + " — utiliser l'arrêt d'urgence matériel."
    : "Arrêt envoyé";
}

export function monterBarre(conteneur, { store, appeler, theme }) {
  const logo = el("div", "logo");
  const img = el("img"); img.src = "public/logo-viscotec.png"; img.alt = "ViscoTec"; logo.append(img);
  const titre = el("div", "titre", "Banc de dosage"); titre.append(el("small", "", "EC200 2.0 · Janome JR3303N"));
  const nav = el("nav", "principale");
  const liens = {};
  for (const p of PAGES) { const a = el("a", "", LIBELLES[p]); a.href = hashPour(p); liens[p] = a; nav.append(a); }
  const badgeRobot = el("span", "badge"), badgeDoseur = el("span", "badge");
  const position = el("span", "position");
  const btnTheme = el("button", "btn-theme"); btnTheme.type = "button";
  const accueil = el("button", "go-home", LIBELLE_HOME); accueil.type = "button";
  accueil.title = "Ramener le robot à l'origine (0/0/0) : il se déplace lentement, Z d'abord puis XY";
  const arret = el("button", "arret", "ARRÊT"); arret.type = "button";
  conteneur.replaceChildren(logo, titre, nav, el("div", "espace"), badgeRobot, badgeDoseur, position, btnTheme, accueil, arret);

  const bandeau = document.getElementById("bandeau-erreur");
  let minuteurInfo = null;
  function afficherErreur(message, info = false) {
    clearTimeout(minuteurInfo);
    bandeau.textContent = message || "";
    bandeau.classList.toggle("visible", !!message);
    bandeau.classList.toggle("info", !!message && info);
    if (message && info) minuteurInfo = setTimeout(() => afficherErreur(""), 3000);
  }

  store.abonner((etat) => {
    const b = badgesDepuis(etat);
    badgeRobot.className = "badge " + b.robot.classe; badgeRobot.textContent = b.robot.texte;
    badgeDoseur.className = "badge " + b.doseur.classe; badgeDoseur.textContent = b.doseur.texte;
    position.textContent = formaterPosition(etat && etat.robot.position);
    majAccueil(etat);
  });

  // Go home : ramène le robot en 0/0/0 (utile après une erreur, quand il reste en position). Le robot BOUGE : confirmation en
  // deux appuis (pas de confirm() natif, qui bloquerait la page, ARRÊT compris). Le 2e appui arme le robot si besoin.
  let minuteurConfirmation = null;
  const enConfirmation = () => minuteurConfirmation !== null;
  function annulerConfirmation() {
    clearTimeout(minuteurConfirmation); minuteurConfirmation = null;
    accueil.classList.remove("confirme"); accueil.textContent = LIBELLE_HOME;
  }
  function majAccueil(etat) {
    const e = etat || store.courant();
    const raison = raisonHomeImpossible(e);
    accueil.disabled = !!raison && !enConfirmation();
    if (raison && enConfirmation()) annulerConfirmation();
    accueil.title = raison || "Ramener le robot à l'origine (0/0/0) : il se déplace lentement, Z d'abord puis XY";
  }
  async function allerALorigine() {
    accueil.disabled = true;
    try {
      const e = store.courant();
      if (!(e && e.robot && e.robot.arme)) await appeler("/robot/armer", { methode: "POST" });
      await appeler("/robot/retour-origine", { methode: "POST" });
      afficherErreur("Go home : le robot retourne à l'origine (0/0/0)…", true);
    } catch (err) {
      afficherErreur("Go home impossible : " + (err && err.message ? err.message : err));
    } finally {
      setTimeout(() => majAccueil(), 3000);
    }
  }
  accueil.addEventListener("click", () => {
    if (!enConfirmation()) {
      accueil.classList.add("confirme"); accueil.textContent = "Zone dégagée ? Confirmer";
      minuteurConfirmation = setTimeout(annulerConfirmation, DELAI_CONFIRMATION_MS);
      return;
    }
    annulerConfirmation();
    allerALorigine();
  });

  const libelleTheme = () => (document.documentElement.dataset.theme === "dark" ? "Thème clair" : "Thème sombre");
  btnTheme.textContent = libelleTheme();
  btnTheme.addEventListener("click", () => { theme.basculer(); btnTheme.textContent = libelleTheme(); });

  // ARRÊT : l'appel part tout de suite, sans attendre ni mettre quoi que ce soit en file.
  function declencherArret() {
    appeler("/api/stop", { methode: "POST" }).then(() => afficherErreur(messageArret(null), true))
      .catch((e) => afficherErreur(messageArret(e)));
  }
  arret.addEventListener("click", declencherArret);

  return {
    marquerPage(page) { for (const p of PAGES) liens[p].classList.toggle("on", p === page); },
    afficherErreur,
    declencherArret,
  };
}
