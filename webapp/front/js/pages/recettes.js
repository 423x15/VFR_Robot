// Écran Recettes : cartes des dessins enregistrés. Aucun lancement ici : Open charge la recette dans l'Atelier, qui garde
// seul le Run / Dry run / la simulation, la confirmation, la progression, ARRÊT et les verrous (un seul chemin d'exécution).
// Rangement par dossiers et liens vidéo : PATCH /api/recettes/{id}/meta (ni nouvelle version, ni perte du statut « testé »).
import { el } from "../dom.js";
import { hashPour } from "../router.js";
import { projetCourant } from "./atelier/projet.js";
import { recetteInitiale } from "./atelier/modele.js";
import { plateauDepuisConfig } from "./atelier/plateau.js";
import { sauvegarder } from "./atelier/memoire.js";
import { demander } from "./recettes/intention.js";
import { monterLive } from "./recettes/live.js";
import { creerVignettes, photographier } from "./recettes/vignette3d.js";
import { libelleStatut, filtrer, meta, vignetteSvg, dossiersDe, nomDossier, copieDe, AUCUN } from "./recettes/modele.js";
import { menuCarte } from "./recettes/menu.js";
import { panneauVideos } from "./recettes/videos.js";

const DELAI_CONFIRMATION_MS = 4000;
const CATEGORIES = [["toutes", "All"], ["cordons", "Beads"], ["potting", "Potting"]];
let vignette3d = null;                 // gardé entre deux visites de la page : chaque photo n'est prise qu'une fois

export function monter(conteneur, { store, appeler, sous }) {
  const live = sous === "live";
  let liste = [], config = null, texte = "", categorie = "toutes", dossier = "tous", erreur = "", message = "", charge = false, demonte = false;
  const minuteurs = new Set(), videosOuvertes = new Set();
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

  function basculerVideos(id) { if (!videosOuvertes.delete(id)) videosOuvertes.add(id); rendre(); }

  async function patcherMeta(id, corps, confirmation) {
    try { await appeler(`/api/recettes/${id}/meta`, { methode: "PATCH", corps }); message = confirmation; await recharger(); }
    catch (e) { message = e.message || String(e); rendre(); }
  }

  async function dupliquer(r) {
    try {
      const complete = await appeler(`/api/recettes/${r.id}`);
      const nouvelle = await appeler("/api/recettes", { methode: "POST", corps: copieDe(complete) });
      const rangement = {};
      if (r.dossier) rangement.dossier = r.dossier;
      if (r.videos?.length) rangement.videos = r.videos;
      if (Object.keys(rangement).length) await appeler(`/api/recettes/${nouvelle.id}/meta`, { methode: "PATCH", corps: rangement });
      message = `Recipe “${nouvelle.nom}” duplicated`;
      await recharger();
    } catch (e) { message = e.message || String(e); rendre(); }
  }

  function entreesMenu(r) {
    const noms = dossiersDe(liste).map((d) => d.nom);
    const ranger = (nom) => patcherMeta(r.id, { dossier: nom }, nom ? `Moved to “${nom}”` : "Moved out of its folder");
    const autres = noms.filter((n) => n.toLowerCase() !== (r.dossier || "").trim().toLowerCase());
    return [
      { texte: r.videos?.length ? "Videos" : "Add a video link", action: () => basculerVideos(r.id) },
      { texte: "Move to…", sous: () => [
        ...autres.map((n) => ({ texte: n, action: () => ranger(n) })),
        ...(r.dossier ? [{ texte: "Unsorted", action: () => ranger("") }] : []),
        { texte: "New folder…", saisie: { placeholder: "Folder name", valider: (t) => { const n = nomDossier(t, noms); if (!n) throw new Error("Type a folder name."); ranger(n); } } },
      ] },
      { texte: "Duplicate", action: () => dupliquer(r) },
      { texte: "Export", href: `/api/recettes/${r.id}/export`, download: `${r.id}.json` },
      { texte: "Delete", confirmer: "Confirm deletion", action: () => supprimer(r) },
    ];
  }

  function puces() {
    const noms = dossiersDe(liste), sans = liste.filter((r) => !(r.dossier || "").trim()).length;
    const barreD = el("div", "puces-dossiers"); barreD.setAttribute("role", "group"); barreD.setAttribute("aria-label", "Folders");
    const puce = (id, texte, n) => {
      const b = el("button", `puce${dossier === id ? " on" : ""}`, `${texte} ${n}`); b.type = "button"; b.setAttribute("aria-pressed", String(dossier === id));
      b.addEventListener("click", () => { dossier = id; rendre(); }); return b;
    };
    barreD.append(puce("tous", "All", liste.length), ...noms.map((d) => puce(d.nom, d.nom, d.n)));
    if (sans) barreD.append(puce(AUCUN, "Unsorted", sans));
    return barreD;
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
    const droite = el("div", "liens");
    if (r.videos?.length) {
      const bVideos = el("button", "lien-videos", `▶ ${r.videos.length}`); bVideos.type = "button";
      bVideos.setAttribute("aria-label", `Videos (${r.videos.length})`); bVideos.setAttribute("aria-expanded", String(videosOuvertes.has(r.id)));
      bVideos.addEventListener("click", () => basculerVideos(r.id));
      droite.append(bVideos);
    }
    droite.append(menuCarte(() => entreesMenu(r)));
    const ligne = el("div", "ligne-statut"); ligne.append(badge, droite);
    cb.append(el("h3", "", r.nom), el("div", "meta", `${meta(r)}${r.materiau ? " · " + r.materiau : ""}`), ligne);
    if (r.dossier) cb.append(el("div", "dossier-carte", `📁 ${r.dossier}`));
    const ca = el("div", "ca");
    const bOpen = el("button", "btn sm pri", "Open"); bOpen.type = "button";
    deuxTemps(bOpen, "Replace?", () => ouvrir(r.id, null), dessinAPerdre);      // le dessin non enregistré ne se perd jamais sans confirmation
    ca.append(bOpen);
    c.append(vig, cb);
    if (videosOuvertes.has(r.id)) c.append(panneauVideos(r, { appeler, apres: recharger, fermer: () => basculerVideos(r.id) }));
    c.append(ca);
    return c;
  }

  function rendre() {
    if (demonte) return;
    info.textContent = message;
    if (live) return;                                  // la vue Live se rend elle-même (recettes/live.js)
    for (const [id, b] of boutonsCat) { b.classList.toggle("on", id === categorie); b.setAttribute("aria-pressed", String(id === categorie)); }
    if (charge && !erreur) {                           // le dossier choisi n'existe plus (dernière recette déplacée ou supprimée) : retour sur All
      const reste = dossier === "tous" || (dossier === AUCUN ? liste.some((r) => !(r.dossier || "").trim()) : dossiersDe(liste).some((d) => d.nom.toLowerCase() === dossier.toLowerCase()));
      if (!reste) dossier = "tous";
    }
    const vues = filtrer(liste, { texte, categorie, dossier });
    const enTete = charge && !erreur && dossiersDe(liste).length ? [puces()] : [];
    if (erreur) {
      const bloc = el("div", "vide alerte err", erreur), re = el("button", "btn sm", "Retry"); re.type = "button";
      re.addEventListener("click", recharger); bloc.append(re);
      grille.replaceChildren(bloc);
    } else if (charge && !liste.length) {
      grille.replaceChildren(el("div", "vide hint", "No recipes. Draw in the Workshop, then “Save to Recipes”."));
    } else if (charge && !vues.length) {
      grille.replaceChildren(...enTete, el("div", "vide hint", "No recipe matches the search."));
    } else {
      grille.replaceChildren(...enTete, ...vues.map(carte));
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
