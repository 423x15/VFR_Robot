// Écran Atelier : dessin d'éléments (points, cordons) sur le plateau. Rien ne part au robot dans cette version.
// La logique est dans pages/atelier/*.js (modules purs testés) ; ce fichier assemble le DOM.
import { el, saisieTexte } from "../dom.js";
import { decimale } from "../format.js";
import { monterCanvas } from "./atelier/canvas.js";
import { projetCourant, projetExiste } from "./atelier/projet.js";
import { recetteInitiale } from "./atelier/modele.js";
import { sauvegarder, restaurer } from "./atelier/memoire.js";
import { prendre } from "./recettes/intention.js";
import { plateauDepuisConfig, positionVersPlateau, vueInitiale, boiteVue, zoomerAutour, deplacerVue } from "./atelier/plateau.js";
import { creerSaisie, outilDepuisTouche } from "./atelier/saisie.js";
import { monterPanneau } from "./atelier/panneau.js";
import { monterBarre } from "./atelier/barre.js";
import { couleurTension } from "./atelier/debit-trace.js";

// [outil, libellé, raccourci] par section, dans l'ordre de la maquette.
const SECTIONS = [
  ["Sélection", [["selection", "Sélectionner", "V"]]],
  ["Dosage", [["point", "Point", "P"], ["libre", "Cordon libre", "C"]]],
  ["Formes", [["ligne", "Ligne", "L"], ["rectangle", "Rectangle", "R"], ["cercle", "Cercle", "O"], ["spirale", "Spirale", "S"], ["sinusoide", "Sinusoïde", "N"]]],
];

export function monter(conteneur, { store, appeler }) {
  let positionDirecte = null;                         // position du robot reçue pendant une exécution (plateau, mm)
  let noeudProfil = -1, derniereSelection = null;     // nœud du profil de débit mis en avant (graphique ↔ plateau)
  let config = null, plateau = plateauDepuisConfig(null), vue = vueInitiale(), demonte = false;
  const nouveau = !projetExiste();       // une recette déjà modifiée n'est pas écrasée au retour sur la page
  const projet = projetCourant(recetteInitiale(null));
  const restaure = nouveau && restaurer(projet);      // rechargement de la page : le projet revient de la mémoire locale
  const nettoyages = [];

  const saisie = creerSaisie({
    plateau,
    onVue: (m) => {
      if (m.deplacement) vue = deplacerVue(plateau, vue, -m.deplacement[0], -m.deplacement[1]);
      if (m.pincement) vue = zoomerAutour(plateau, vue, m.pincement.facteur, m.pincement.centre);
    },
    onSelection: (id) => projet.selectionner(id),
    onDeplacer: (id, du, dv) => projet.deplacer(id, du, dv, plateau),
    onPoignee: (id, i, u, v) => projet.deplacerPoignee(id, i, u, v, plateau),
  });

  // ---------------------------------------------------------------- DOM
  const racine = el("div", "atelier");
  const outils = el("aside", "outils");
  const boutonsOutils = new Map();
  for (const [titre, liste] of SECTIONS) {
    outils.append(el("h4", "", titre));
    for (const [id, nom, touche] of liste) {
      const b = el("button", "outil", nom); b.type = "button";
      b.append(el("kbd", "", touche));
      b.addEventListener("click", () => { saisie.choisirOutil(id); majUI(); });
      boutonsOutils.set(id, b); outils.append(b);
    }
  }
  outils.append(el("h4", "", "Importer"));
  const importer = el("button", "outil", "Image · SVG · 3D"); importer.type = "button"; importer.disabled = true;
  importer.title = "Hors périmètre de cette version"; outils.append(importer);

  const zone = el("div", "zone"), cadre = el("div", "cadre"), plateauEl = el("div", "plateau");
  cadre.append(plateauEl); zone.append(cadre);

  const modes = el("div", "modes");
  const seg = el("div", "seg");
  const bNaviguer = el("button", "", "Naviguer"), bDessiner = el("button", "", "Dessiner");
  for (const b of [bNaviguer, bDessiner]) b.type = "button";
  bNaviguer.addEventListener("click", () => { saisie.choisirMode("naviguer"); majUI(); });
  bDessiner.addEventListener("click", () => { saisie.choisirMode("dessiner"); majUI(); });
  seg.append(bNaviguer, bDessiner);
  const puceTrace = el("span", "chip"), bAnnuler = el("button", "btn sm", "Annuler"), bValider = el("button", "btn sm pri", "Valider le tracé");
  bAnnuler.type = bValider.type = "button"; bValider.style.padding = "0 16px";
  modes.append(seg, puceTrace, bAnnuler, bValider);
  const alerteZone = el("div", "alerte warn alerte-zone"); alerteZone.hidden = true; alerteZone.setAttribute("role", "status");
  zone.append(modes, alerteZone);

  const infos = el("div", "info"), puceTaille = el("span", "chip"), puceCurseur = el("span", "chip", "Curseur —");
  const legende = el("span", "chip legende-debit"), degrade = el("span", "degrade");
  degrade.style.background = `linear-gradient(90deg, ${[0, 2.5, 5, 7.5, 10].map(couleurTension).join(", ")})`;
  legende.append(document.createTextNode("Débit 0 V"), degrade, document.createTextNode("10 V"));
  infos.append(puceTaille, puceCurseur, legende); zone.append(infos);
  const zoomEl = el("div", "zoom");
  const bMoins = el("button", "", "−"), bPct = el("button", "mono"), bPlus = el("button", "", "+");
  for (const b of [bMoins, bPct, bPlus]) b.type = "button";
  bPct.style.cssText = "width:56px;font-size:12px"; bMoins.setAttribute("aria-label", "Zoom arrière"); bPlus.setAttribute("aria-label", "Zoom avant");
  bPct.title = "Réinitialiser le zoom";
  zoomEl.append(bMoins, bPct, bPlus); zone.append(zoomEl);

  const panneau = el("aside", "panneau");
  const barre = el("div", "barre-action");
  racine.append(outils, zone, panneau, barre);
  conteneur.replaceChildren(racine);
  const panneauVue = monterPanneau(panneau, { projet, onNoeud: (i) => { noeudProfil = i; canvas.rendre(); } }), barreVue = monterBarre(barre, {
    projet, store, appeler, getCalibre: () => plateau.calibre,
    onVerrou: (v) => { racine.classList.toggle("verrou", v); if (v) saisie.annulerBrouillon(); majUI(); },
    onPosition: (p) => { positionDirecte = p; canvas.rendre(); },
  });

  // ---------------------------------------------------------------- affichage
  const position = () => {
    if (positionDirecte) return positionDirecte;
    const e = store.courant();
    return positionVersPlateau(config && config.calibration, e && e.robot && e.robot.position);
  };
  const canvas = monterCanvas(plateauEl, {
    getPlateau: () => plateau, getProjet: () => projet, getVue: () => vue,
    getBrouillon: () => saisie.brouillon, getPosition: position, getNoeud: () => noeudProfil, saisie,
    onChange: () => { majUI(); },
    onCurseur: ([u, v]) => { puceCurseur.textContent = `Curseur ${decimale(u, 1)} · ${decimale(v, 1)}`; },
    onMolette: (facteur, centre) => { vue = zoomerAutour(plateau, vue, facteur, centre); majUI(); },
  });

  function majUI() {
    const dims = `${decimale(plateau.largeur, 0)} × ${decimale(plateau.profondeur, 0)} mm`;
    puceTaille.textContent = plateau.calibre ? `Plateau ${dims}` : `Course ${dims} · non calibré`;
    for (const [id, b] of boutonsOutils) { b.classList.toggle("on", saisie.outil === id); b.setAttribute("aria-pressed", String(saisie.outil === id)); }
    bNaviguer.setAttribute("aria-pressed", String(saisie.mode === "naviguer")); bDessiner.setAttribute("aria-pressed", String(saisie.mode === "dessiner"));
    bNaviguer.classList.toggle("on", saisie.mode === "naviguer");
    bDessiner.classList.toggle("on", saisie.mode === "dessiner");
    bDessiner.disabled = saisie.outil === "selection";
    const brouillon = !!saisie.brouillon;
    puceTrace.hidden = bAnnuler.hidden = bValider.hidden = !brouillon;
    puceTrace.textContent = saisie.texteBandeau();
    alerteZone.hidden = !saisie.message;
    alerteZone.textContent = saisie.message;
    bPct.textContent = `${Math.round(boiteVue(plateau, vue).w ? (plateau.largeur / boiteVue(plateau, vue).w) * 100 : 100)} %`;
    saisie.selection = projet.etat().selection;
    if (saisie.selection !== derniereSelection) { derniereSelection = saisie.selection; noeudProfil = -1; }
    panneauVue.rendre(); barreVue.rendre();
    canvas.rendre();
  }

  bAnnuler.addEventListener("click", () => { saisie.annulerBrouillon(); saisie.message = ""; majUI(); });
  bValider.addEventListener("click", () => {
    const r = saisie.validerBrouillon();
    if (r.ok) projet.ajouter(r.elements); else saisie.message = r.message;
    majUI();
  });
  const zoomBouton = (facteur) => () => {
    const b = boiteVue(plateau, vue);
    vue = zoomerAutour(plateau, vue, facteur, [b.x + b.w / 2, b.y + b.h / 2]); majUI();
  };
  bMoins.addEventListener("click", zoomBouton(1 / 1.5)); bPlus.addEventListener("click", zoomBouton(1.5));
  bPct.addEventListener("click", () => { vue = vueInitiale(); majUI(); });

  // Raccourcis : V P C L R O S N choisissent l'outil, Suppr / Retour arrière supprime la sélection. Jamais Échap (= ARRÊT).
  function touche(e) {
    if (racine.classList.contains("verrou") || e.repeat || e.defaultPrevented || saisieTexte(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const outil = outilDepuisTouche(e);
    if (outil) { e.preventDefault(); saisie.choisirOutil(outil); majUI(); return; }
    if ((e.code === "Delete" || e.code === "Backspace") && projet.etat().selection) {
      e.preventDefault(); projet.supprimer(projet.etat().selection);
    }
  }
  window.addEventListener("keydown", touche); nettoyages.push(() => window.removeEventListener("keydown", touche));

  nettoyages.push(projet.abonner(majUI), projet.abonner(() => sauvegarder(projet)), store.abonner(majUI));
  const demande = prendre();
  if (demande) barreVue.inviter(demande);
  window.addEventListener("resize", majUI); nettoyages.push(() => window.removeEventListener("resize", majUI));
  majUI();

  appeler("/api/config").then((cfg) => {
    if (demonte) return;
    config = cfg; plateau = plateauDepuisConfig(cfg); saisie.plateau = plateau;
    if (nouveau && !restaure) projet.modifierRecette(recetteInitiale(cfg));
    majUI();
  }).catch(() => { /* configuration illisible : course par défaut, puce « non calibré » */ });

  if (location.search.includes("debug")) window.__atelier = { projet, saisie, plateau: () => plateau };

  return () => { demonte = true; barreVue.fermer(); nettoyages.forEach((f) => f()); conteneur.replaceChildren(); };
}
