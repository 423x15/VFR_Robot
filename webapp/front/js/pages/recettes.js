// Écran Recettes : cartes des dessins enregistrés. Aucun lancement ici : Ouvrir / Simuler / Lancer chargent la recette dans
// l'Atelier, qui garde seul la confirmation, la progression, ARRÊT et les verrous (un seul chemin d'exécution).
import { el } from "../dom.js";
import { hashPour } from "../router.js";
import { projetCourant } from "./atelier/projet.js";
import { recetteInitiale } from "./atelier/modele.js";
import { plateauDepuisConfig } from "./atelier/plateau.js";
import { sauvegarder } from "./atelier/memoire.js";
import { demander } from "./recettes/intention.js";
import { monterLive } from "./recettes/live.js";
import { creerVignettes, photographier } from "./recettes/vignette3d.js";
import { libelleStatut, filtrer, meta, vignetteSvg } from "./recettes/modele.js";

const DELAI_CONFIRMATION_MS = 4000;
const CATEGORIES = [["toutes", "All"], ["cordons", "Beads"], ["potting", "Potting"]];
let vignette3d = null;                 // gardé entre deux visites de la page : chaque photo n'est prise qu'une fois

export function monter(conteneur, { store, appeler, sous }) {
  const live = sous === "live";
  let liste = [], config = null, texte = "", categorie = "toutes", erreur = "", message = "", charge = false, demonte = false;
  const minuteurs = new Set();
  const projet = projetCourant(recetteInitiale(null));

  const racine = el("div", "recettes");
  const barre = el("div", "rbar"), grille = el("div", "grille");
  racine.append(barre, grille);
  conteneur.replaceChildren(racine);

  // Barre : recherche, filtres, Nouvelle recette
  const recherche = el("input", "val"); recherche.type = "search"; recherche.placeholder = "Search recipes…";
  recherche.setAttribute("aria-label", "Search recipes");
  const seg = el("div", "seg"), boutonsCat = new Map();
  for (const [id, nom] of CATEGORIES) {
    const b = el("button", "", nom); b.type = "button";
    b.addEventListener("click", () => { categorie = id; rendre(); });
    boutonsCat.set(id, b); seg.append(b);
  }
  const bNouvelle = el("button", "btn pri", "New recipe"); bNouvelle.type = "button";
  const info = el("span", "hint info-recettes"); info.setAttribute("role", "status");
  const bLive = el("a", "btn sm", "Live with Claude"); bLive.href = hashPour("recettes", "live");
  bLive.title = "Ask Claude to create a recipe and watch it being drawn";
  barre.append(recherche, seg, info, el("div", "espace"), bLive, bNouvelle);
  recherche.addEventListener("input", () => { texte = recherche.value; rendre(); });

  const enCours = () => { const e = store.courant(); return !!(e && (e.cordon_en_cours || e.cordon_actif)); };
  const dessinAPerdre = () => (projet.etat().elements.length > 0 || !!projet.source()) && projet.modifie();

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
    if (enCours()) { message = "A run is in progress: wait for it to finish before opening another recipe."; rendre(); return; }
    try {
      const r = await appeler(`/api/recettes/${id}`);
      projet.charger({ id: r.id, version: r.version, recette: { ...recetteInitiale(config), ...r.reglages, nom: r.nom, materiau: r.materiau }, elements: r.elements, piece: r.piece, image_fond: r.image_fond });
      versAtelier(intention);
    } catch (e) { message = e.message || String(e); rendre(); }
  }

  deuxTemps(bNouvelle, "Discard the unsaved drawing?", () => {
    if (enCours()) { message = "A run is in progress: wait for it to finish."; rendre(); return; }
    projet.nouveau(recetteInitiale(config), { annulable: true }); versAtelier(null);       // Ctrl+Z dans l'Atelier ramène le dessin
  }, dessinAPerdre);

  async function supprimer(r) {
    try {
      await appeler(`/api/recettes/${r.id}`, { methode: "DELETE" });
      const s = projet.source();
      if (s && s.id === r.id) { const { recette, elements, piece, image_fond } = projet.etat(); projet.charger({ id: null, recette, elements, piece, image_fond }); sauvegarder(projet); }
      message = `Recipe “${r.nom}” deleted`;
      await recharger();
    } catch (e) { message = e.message || String(e); rendre(); }
  }

  function carte(r) {
    const c = el("div", "carte");
    const vig = el("div", "vig"); vig.innerHTML = vignetteSvg(r.elements, config ? plateauDepuisConfig(config) : null, { jonction_mm: config?.jonction?.longueur_mm }, r.image_fond);
    if (r.piece) {                       // recette avec une pièce : la vue 3D remplace le dessin dès qu'elle est prête
      vignette3d ||= creerVignettes((recette, voulue) => photographier(recette, appeler, voulue));
      vignette3d(r, () => !demonte).then((url) => {
        if (!url) return;
        const img = el("img"); img.src = url; img.alt = "3D preview of the part and its beads";
        vig.replaceChildren(img);
      });
    }
    const cb = el("div", "cb");
    const st = libelleStatut(r.statut);
    const badge = el("span", `badge ${st.classe}`, st.texte);
    const liens = el("div", "liens");
    const exporter = el("a", "lien", "Export"); exporter.href = `/api/recettes/${r.id}/export`; exporter.download = `${r.id}.json`;
    const bSuppr = el("button", "lien", "Delete"); bSuppr.type = "button";
    deuxTemps(bSuppr, "Confirm deletion", () => supprimer(r));
    liens.append(exporter, bSuppr);
    const ligne = el("div", "ligne-statut"); ligne.append(badge, liens);
    cb.append(el("h3", "", r.nom), el("div", "meta", `${meta(r)}${r.materiau ? " · " + r.materiau : ""}`), ligne);
    const ca = el("div", "ca");
    const action = (libelle, classe, intention) => {
      const b = el("button", `btn sm ${classe}`.trim(), libelle); b.type = "button";
      deuxTemps(b, "Replace?", () => ouvrir(r.id, intention), dessinAPerdre);   // le dessin non enregistré ne se perd jamais sans confirmation
      return b;
    };
    ca.append(action("Open", "", null), action("Simulate", "", "simuler"), action("Run", "pri", "lancer"));
    c.append(vig, cb, ca);
    return c;
  }

  function rendre() {
    if (demonte) return;
    info.textContent = message;
    if (live) return;                                  // la vue Live se rend elle-même (recettes/live.js)
    for (const [id, b] of boutonsCat) { b.classList.toggle("on", id === categorie); b.setAttribute("aria-pressed", String(id === categorie)); }
    const vues = filtrer(liste, { texte, categorie });
    if (erreur) {
      const bloc = el("div", "vide alerte err", erreur), re = el("button", "btn sm", "Retry"); re.type = "button";
      re.addEventListener("click", recharger); bloc.append(re);
      grille.replaceChildren(bloc);
    } else if (charge && !liste.length) {
      grille.replaceChildren(el("div", "vide hint", "No recipes. Draw in the Workshop, then “Save to Recipes”."));
    } else if (charge && !vues.length) {
      grille.replaceChildren(el("div", "vide hint", "No recipe matches the search."));
    } else {
      grille.replaceChildren(...vues.map(carte));
    }
  }

  async function recharger() {
    erreur = "";
    try { liste = await appeler("/api/recettes"); charge = true; }
    catch (e) { erreur = e.message || "Recipes unreadable"; }
    rendre();
  }

  appeler("/api/config").then((c) => { config = c; rendre(); }).catch(() => { /* vignettes sur le plateau par défaut */ });
  let quitterLive = () => {};
  if (live) {
    quitterLive = monterLive(racine, {
      appeler, info, getConfig: () => config,
      boutonOuvrir: (bouton, getId) => deuxTemps(bouton, "Replace the unsaved drawing?", () => { const id = getId(); if (id) ouvrir(id, null); }, dessinAPerdre),
    });
  } else {
    rendre();
    recharger();
  }

  return () => { demonte = true; quitterLive(); minuteurs.forEach(clearTimeout); conteneur.replaceChildren(); };
}
