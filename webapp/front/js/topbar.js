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

export function monterBarre(conteneur, { store, appeler, theme }) {
  const logo = el("div", "logo");
  const img = el("img"); img.src = "public/logo-viscotec.png"; img.alt = "ViscoTec"; logo.append(img);
  const titre = el("div", "titre", "Banc de dosage"); titre.append(el("small", "", "plug'n'dose · Janome JR3303N"));
  const nav = el("nav", "principale");
  const liens = {};
  for (const p of PAGES) { const a = el("a", "", LIBELLES[p]); a.href = hashPour(p); liens[p] = a; nav.append(a); }
  const badgeRobot = el("span", "badge"), badgeDoseur = el("span", "badge");
  const position = el("span", "position");
  const btnTheme = el("button", "btn-theme"); btnTheme.type = "button";
  const arret = el("button", "arret", "ARRÊT"); arret.type = "button";
  conteneur.replaceChildren(logo, titre, nav, el("div", "espace"), badgeRobot, badgeDoseur, position, btnTheme, arret);

  const bandeau = document.getElementById("bandeau-erreur");
  function afficherErreur(message) {
    bandeau.textContent = message || "";
    bandeau.classList.toggle("visible", !!message);
  }

  store.abonner((etat) => {
    const b = badgesDepuis(etat);
    badgeRobot.className = "badge " + b.robot.classe; badgeRobot.textContent = b.robot.texte;
    badgeDoseur.className = "badge " + b.doseur.classe; badgeDoseur.textContent = b.doseur.texte;
    position.textContent = formaterPosition(etat && etat.robot.position);
  });

  const libelleTheme = () => (document.documentElement.dataset.theme === "dark" ? "Thème clair" : "Thème sombre");
  btnTheme.textContent = libelleTheme();
  btnTheme.addEventListener("click", () => { theme.basculer(); btnTheme.textContent = libelleTheme(); });

  // ARRÊT : l'appel part tout de suite, sans attendre ni mettre quoi que ce soit en file.
  arret.addEventListener("click", () => {
    appeler("/api/stop", { methode: "POST" }).then(() => afficherErreur(""))
      .catch((e) => afficherErreur("ARRÊT non confirmé par le serveur : " + e.message +
        " — utiliser l'arrêt d'urgence matériel." ));
  });

  return {
    marquerPage(page) { for (const p of PAGES) liens[p].classList.toggle("on", p === page); },
    afficherErreur,
  };
}
