// Menu « ⋯ » d'une carte de recette. Les entrées sont fournies à l'ouverture (elles dépendent de l'état de la page) :
//   { texte, action }                      un clic lance l'action et ferme le menu
//   { texte, href, download }              lien (export)
//   { texte, confirmer, action }           deux temps : le premier clic change le texte, le second agit
//   { texte, sous: () => entrées }         sous-menu (avec « Back »)
//   { texte, saisie: { placeholder, valider(texte) } }   champ de saisie ; valider peut lever une Error (affichée)
import { el } from "../../dom.js";

const DELAI_CONFIRMATION_MS = 4000;

export function menuCarte(entreesDe, etiquette = "More actions") {
  const racine = el("div", "menu-carte");
  const bouton = el("button", "menu-bouton", "⋯"); bouton.type = "button";
  bouton.setAttribute("aria-label", etiquette); bouton.setAttribute("aria-haspopup", "menu"); bouton.setAttribute("aria-expanded", "false");
  const liste = el("div", "menu-liste"); liste.hidden = true; liste.setAttribute("role", "menu");
  racine.append(bouton, liste);
  let minuteur = null;

  const ferme = () => {
    clearTimeout(minuteur);
    liste.hidden = true; bouton.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", dehors, true); document.removeEventListener("keydown", touche, true);
  };
  const dehors = (e) => { if (!racine.isConnected || !racine.contains(e.target)) ferme(); };
  const touche = (e) => { if (e.key === "Escape") { ferme(); bouton.focus(); } };

  function entree(e, parent) {
    if (e.href) { const a = el("a", "menu-item", e.texte); a.href = e.href; if (e.download) a.download = e.download; a.setAttribute("role", "menuitem"); a.addEventListener("click", ferme); return a; }
    const b = el("button", "menu-item", e.texte); b.type = "button"; b.setAttribute("role", "menuitem");
    if (e.sous) b.addEventListener("click", () => afficher(e.sous(), parent));
    else if (e.saisie) b.addEventListener("click", () => formulaire(e, parent));
    else if (e.confirmer) {
      let arme = false;
      b.addEventListener("click", () => {
        if (!arme) { arme = true; b.textContent = e.confirmer; b.classList.add("danger"); minuteur = setTimeout(() => { arme = false; b.textContent = e.texte; b.classList.remove("danger"); }, DELAI_CONFIRMATION_MS); return; }
        ferme(); e.action();
      });
    } else b.addEventListener("click", () => { ferme(); e.action(); });
    return b;
  }

  function formulaire(e, parent) {
    const champ = el("input", "val"); champ.type = "text"; champ.placeholder = e.saisie.placeholder || ""; champ.maxLength = 40;
    champ.setAttribute("aria-label", e.texte);
    const erreur = el("div", "menu-erreur"); erreur.setAttribute("role", "alert");
    const ok = el("button", "btn sm pri", "OK"); ok.type = "button";
    const valider = () => { try { e.saisie.valider(champ.value); ferme(); } catch (err) { erreur.textContent = err.message || String(err); } };
    ok.addEventListener("click", valider);
    champ.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); valider(); } });
    const retour = el("button", "menu-item", "‹ Back"); retour.type = "button"; retour.addEventListener("click", () => afficher(parent));
    const ligne = el("div", "menu-saisie"); ligne.append(champ, ok);
    liste.replaceChildren(retour, ligne, erreur); champ.focus();
  }

  function afficher(entrees, retour) {
    liste.replaceChildren();
    if (retour) { const b = el("button", "menu-item", "‹ Back"); b.type = "button"; b.addEventListener("click", () => afficher(retour)); liste.append(b); }
    for (const e of entrees) liste.append(entree(e, entrees));
  }

  bouton.addEventListener("click", () => {
    if (!liste.hidden) { ferme(); return; }
    afficher(entreesDe());
    liste.hidden = false; bouton.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", dehors, true); document.addEventListener("keydown", touche, true);
  });
  return racine;
}
