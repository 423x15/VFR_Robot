// Barre d'action du bas de l'Atelier. Lancer, Essai à blanc et Enregistrer sont volontairement inactifs dans cette version :
// ils n'appellent jamais le serveur (exécution multi-éléments = plan 4, Recettes = plan 5).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";

export function monterBarre(racine, { projet }) {
  const kv = (valeur, libelle) => { const d = el("div", "kv"); const b = el("b", "", valeur); d.append(b, el("span", "", libelle)); return { d, b }; };
  const nb = kv("0", "éléments"), duree = kv("≈ 0 s", "durée estimée · hors déplacements");
  const inactif = (libelle, titre, classe = "btn") => { const b = el("button", classe, libelle); b.type = "button"; b.disabled = true; b.title = titre; return b; };
  racine.replaceChildren(nb.d, duree.d, el("div", "espace"),
    inactif("Enregistrer dans Recettes", "Disponible avec l'écran Recettes (plan 5)"),
    inactif("Essai à blanc", "Disponible avec l'exécution multi-éléments (plan 4)"),
    inactif("Lancer", "Disponible avec l'exécution multi-éléments (plan 4) : rien ne part au robot", "btn pri"));

  function rendre() {
    const t = projet.totaux();
    nb.b.textContent = String(t.nb);
    duree.b.textContent = `≈ ${t.duree_s < 10 ? decimale(t.duree_s, 1) : Math.round(t.duree_s)} s`;
  }
  rendre();
  return { rendre };
}
