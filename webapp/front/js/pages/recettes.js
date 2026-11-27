// Écran Recettes : cartes des dessins enregistrés. Aucun lancement ici : Ouvrir / Simuler / Lancer chargent la recette dans
// l'Atelier, qui garde seul la confirmation, la progression, ARRÊT et les verrous (un seul chemin d'exécution).
import { el } from "../dom.js";
import { hashPour } from "../router.js";
import { projetCourant } from "./atelier/projet.js";
import { recetteInitiale } from "./atelier/modele.js";
import { plateauDepuisConfig } from "./atelier/plateau.js";
import { sauvegarder } from "./atelier/memoire.js";
import { demander } from "./recettes/intention.js";
import { libelleStatut, filtrer, meta, vignetteSvg } from "./recettes/modele.js";

const DELAI_CONFIRMATION_MS = 4000;
const CATEGORIES = [["toutes", "Toutes"], ["cordons", "Cordons"], ["potting", "Potting"]];

export function monter(conteneur, { store, appeler }) {
  let liste = [], config = null, texte = "", categorie = "toutes", erreur = "", message = "", charge = false, demonte = false;
  const minuteurs = new Set();
  const projet = projetCourant(recetteInitiale(null));

  const racine = el("div", "recettes");
  const barre = el("div", "rbar"), grille = el("div", "grille");
  racine.append(barre, grille);
  conteneur.replaceChildren(racine);

  // Barre : recherche, filtres, Nouvelle recette
  const recherche = el("input", "val"); recherche.type = "search"; recherche.placeholder = "Rechercher une recette…";
  recherche.setAttribute("aria-label", "Rechercher une recette");
  const seg = el("div", "seg"), boutonsCat = new Map();
  for (const [id, nom] of CATEGORIES) {
    const b = el("button", "", nom); b.type = "button";
    b.addEventListener("click", () => { categorie = id; rendre(); });
    boutonsCat.set(id, b); seg.append(b);
  }
  const bNouvelle = el("button", "btn pri", "Nouvelle recette"); bNouvelle.type = "button";
  const info = el("span", "hint info-recettes"); info.setAttribute("role", "status");
  barre.append(recherche, seg, info, el("div", "espace"), bNouvelle);
  recherche.addEventListener("input", () => { texte = recherche.value; rendre(); });

  const enCours = () => { const e = store.courant(); return !!(e && (e.cordon_en_cours || e.cordon_actif)); };
  const dessinAPerdre = () => projet.etat().elements.length > 0 && projet.modifie();

  // Bouton à deux temps : jamais de confirm() natif (il bloquerait la page, ARRÊT compris).
  function deuxTemps(bouton, libelleConfirmation, action, exige = () => true) {
    const libelle = bouton.textContent;
    let armé = false, t = null;
    const reinit = () => { armé = false; clearTimeout(t); minuteurs.delete(t); bouton.textContent = libelle; };
    bouton.addEventListener("click", () => {
      if (!exige()) { action(); return; }
      if (!armé) { armé = true; bouton.textContent = libelleConfirmation; t = setTimeout(reinit, DELAI_CONFIRMATION_MS); minuteurs.add(t); return; }
      reinit(); action();
    });
  }

  function versAtelier(intention) { demander(intention); sauvegarder(projet); location.hash = hashPour("atelier"); }

  async function ouvrir(id, intention) {
    if (enCours()) { message = "Une exécution est en cours : attendre sa fin avant d'ouvrir une autre recette."; rendre(); return; }
    try {
      const r = await appeler(`/api/recettes/${id}`);
      projet.charger({ id: r.id, version: r.version, recette: { ...recetteInitiale(config), ...r.reglages, nom: r.nom, materiau: r.materiau }, elements: r.elements });
      versAtelier(intention);
    } catch (e) { message = e.message || String(e); rendre(); }
  }

  deuxTemps(bNouvelle, "Abandonner le dessin non enregistré ?", () => {
    if (enCours()) { message = "Une exécution est en cours : attendre sa fin."; rendre(); return; }
    projet.nouveau(recetteInitiale(config)); versAtelier(null);
  }, dessinAPerdre);

  async function supprimer(r) {
    try {
      await appeler(`/api/recettes/${r.id}`, { methode: "DELETE" });
      const s = projet.source();
      if (s && s.id === r.id) { const { recette, elements } = projet.etat(); projet.charger({ id: null, recette, elements }); sauvegarder(projet); }
      message = `Recette « ${r.nom} » supprimée`;
      await recharger();
    } catch (e) { message = e.message || String(e); rendre(); }
  }

  function carte(r) {
    const c = el("div", "carte");
    const vig = el("div", "vig"); vig.innerHTML = vignetteSvg(r.elements, config ? plateauDepuisConfig(config) : null);
    const cb = el("div", "cb");
    const st = libelleStatut(r.statut);
    const badge = el("span", `badge ${st.classe}`, st.texte);
    const liens = el("div", "liens");
    const exporter = el("a", "lien", "Exporter"); exporter.href = `/api/recettes/${r.id}/export`; exporter.download = `${r.id}.json`;
    const bSuppr = el("button", "lien", "Supprimer"); bSuppr.type = "button";
    deuxTemps(bSuppr, "Confirmer la suppression", () => supprimer(r));
    liens.append(exporter, bSuppr);
    const ligne = el("div", "ligne-statut"); ligne.append(badge, liens);
    cb.append(el("h3", "", r.nom), el("div", "meta", `${meta(r)}${r.materiau ? " · " + r.materiau : ""}`), ligne);
    const ca = el("div", "ca");
    const action = (libelle, classe, intention) => {
      const b = el("button", `btn sm ${classe}`.trim(), libelle); b.type = "button";
      deuxTemps(b, "Remplacer ?", () => ouvrir(r.id, intention), dessinAPerdre);   // le dessin non enregistré ne se perd jamais sans confirmation
      return b;
    };
    ca.append(action("Ouvrir", "", null), action("Simuler", "", "simuler"), action("Lancer", "pri", "lancer"));
    c.append(vig, cb, ca);
    return c;
  }

  function rendre() {
    if (demonte) return;
    for (const [id, b] of boutonsCat) { b.classList.toggle("on", id === categorie); b.setAttribute("aria-pressed", String(id === categorie)); }
    info.textContent = message;
    const vues = filtrer(liste, { texte, categorie });
    if (erreur) {
      const bloc = el("div", "vide alerte err", erreur), re = el("button", "btn sm", "Réessayer"); re.type = "button";
      re.addEventListener("click", recharger); bloc.append(re);
      grille.replaceChildren(bloc);
    } else if (charge && !liste.length) {
      grille.replaceChildren(el("div", "vide hint", "Aucune recette. Dessiner dans l'Atelier, puis « Enregistrer dans Recettes »."));
    } else if (charge && !vues.length) {
      grille.replaceChildren(el("div", "vide hint", "Aucune recette ne correspond à la recherche."));
    } else {
      grille.replaceChildren(...vues.map(carte));
    }
  }

  async function recharger() {
    erreur = "";
    try { liste = await appeler("/api/recettes"); charge = true; }
    catch (e) { erreur = e.message || "Recettes illisibles"; }
    rendre();
  }

  rendre();
  appeler("/api/config").then((c) => { config = c; rendre(); }).catch(() => { /* vignettes sur le plateau par défaut */ });
  recharger();

  return () => { demonte = true; minuteurs.forEach(clearTimeout); conteneur.replaceChildren(); };
}
