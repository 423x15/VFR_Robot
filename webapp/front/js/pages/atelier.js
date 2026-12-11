// Écran Atelier : dessin d'éléments (points, cordons) sur le plateau. Rien ne part au robot dans cette version.
// La logique est dans pages/atelier/*.js (modules purs testés) ; ce fichier assemble le DOM.
import { el, saisieTexte, champNombre } from "../dom.js";
import { decimale } from "../format.js";
import { monterCanvas } from "./atelier/canvas.js";
import { creerImageFond, lireImage, monterContoursPanneau, hauteurImage, coinsImage } from "./atelier/image-panneau.js";
import { monterVerifPosition } from "./atelier/verif-position.js";
import { empreintePiece } from "./atelier/piece.js";
import { projetCourant, projetExiste } from "./atelier/projet.js";
import { recetteInitiale, ecartsAuBanc, reglagesEffectifs, zDeplacementApproche, elementsDansCadre } from "./atelier/modele.js";
import { surfaceEnvoyee } from "./atelier/execution.js";
import { sauvegarder } from "./atelier/memoire.js";
import { prendre } from "./recettes/intention.js";
import { plateauDepuisConfig, positionVersPlateau, vueInitiale, boiteVue, zoomerAutour, deplacerVue } from "./atelier/plateau.js";
import { creerSaisie, outilDepuisTouche } from "./atelier/saisie.js";
import { zDepuisPosition } from "./banc/hauteurs.js";
import { monterPanneau } from "./atelier/panneau.js";
import { monterAssistant, arretsAssistant, assistantAFermer } from "./atelier/assistant-z.js";
import { monterBarre } from "./atelier/barre.js";
import { monterPiecePanneau } from "./atelier/piece-panneau.js";
import { creerSuiviPiece } from "./atelier/relief-plateau.js";
import { monterVueTraces, cleVue3d } from "./atelier/vue-traces.js";
import { couleurTension } from "./atelier/debit-trace.js";
import { definirGarde } from "../garde.js";
import { creerDemo, peutEntrer, peutQuitter, creerAppuiLong } from "./atelier/demo.js";

// Barre de gauche : on CRÉE à gauche, on règle à droite. [outil, libellé, raccourci, infobulle].
const OUTILS_PRINCIPAUX = [["selection", "Select", "V", "Select and move elements"], ["point", "Dot", "P", "Dispensing dot"],
  ["libre", "Bead", "C", "Freehand bead"], ["courbe", "Curve", "U", "Curve through points (tap to add a point)"], ["ligne", "Line", "L", "Straight line"],
  ["texte", "Text", "T", "Write a message in single-stroke capitals: one bead per stroke"]];
// Formes rangées sous « Shape ▸ » (leurs touches marchent toujours directement).
const FORMES = [["rectangle", "Rectangle", "R"], ["cercle", "Circle", "O"], ["spirale", "Spiral", "S"], ["sinusoide", "Sine wave", "N"]];

export function monter(conteneur, { store, appeler }) {
  let positionDirecte = null;                         // position du robot reçue pendant une exécution (plateau, mm)
  let noeudProfil = -1, derniereSelection = null;     // nœud du profil de débit mis en avant (graphique ↔ plateau)
  let config = null, plateau = plateauDepuisConfig(null), vue = vueInitiale(), demonte = false;
  const nouveau = !projetExiste();       // une recette déjà modifiée n'est pas écrasée au retour sur la page
  const projet = projetCourant(recetteInitiale(null));
  const nettoyages = [];
  const demo = creerDemo(projet);

  let pointChoisi = null;                              // point clé de courbe touché sur le plateau : { id, index }
  const pinceau = { v: 3, tailleMm: 10, durete: 0.5, force: 1, gomme: false };     // réglages du pinceau de débit
  const saisie = creerSaisie({
    plateau,
    onPeindre: (m) => {
      if (!m.id) return;
      if (m.phase === "down") { projet.debutTrait(m.id, pinceau); projet.poserTrait(m.id, m.u, m.v, m.mm); }
      else if (m.phase === "move") projet.poserTrait(m.id, m.u, m.v, m.mm);
      else projet.finTrait();
    },
    onAjouter: (elements) => projet.ajouter(elements),
    onVue: (m) => {
      if (demo.actif()) return;                // en démo la vue est fixe
      if (m.deplacement) vue = deplacerVue(plateau, vue, -m.deplacement[0], -m.deplacement[1]);
      if (m.pincement) vue = zoomerAutour(plateau, vue, m.pincement.facteur, m.pincement.centre);
    },
    onSelection: (id) => projet.selectionner(id),
    onCadre: (c) => projet.selectionnerPlusieurs(elementsDansCadre(projet.etat().elements, c)),
    onBasculer: (id) => projet.basculerSelection(id),
    estDansGroupe: (id) => projet.etat().groupe.includes(id),
    onDeplacer: (id, du, dv) => projet.deplacer(id, du, dv, plateau),
    onPoignee: (id, i, u, v, mm) => projet.deplacerPoignee(id, i, u, v, plateau, mm),
    onPointCle: (id, index) => { projet.selectionner(id); pointChoisi = { id, index }; majUI(); },
    onGeste: (g) => (g === "debut" ? projet.debutGeste() : projet.finGeste()),
  });

  // ---------------------------------------------------------------- DOM
  const racine = el("div", "atelier");
  const outils = el("aside", "outils");
  const boutonsOutils = new Map();
  const boutonOutil = (id, nom, touche, info) => {
    const b = el("button", "outil", nom); b.type = "button";
    b.append(el("kbd", "", touche));
    b.setAttribute("aria-label", nom);                 // le libellé visible reste le nom accessible ; l'infobulle complète
    if (info) b.title = info;
    b.addEventListener("click", () => { saisie.choisirOutil(id); majUI(); });
    boutonsOutils.set(id, b);
    return b;
  };
  outils.append(el("h4", "", "Create"));
  for (const [id, nom, touche, info] of OUTILS_PRINCIPAUX) outils.append(boutonOutil(id, nom, touche, info));
  // Réglages de l'outil Texte, sous son bouton : message et hauteur des lettres (le brouillon posé sur le plateau suit).
  const panneauTexte = el("div", "texte-outil"); panneauTexte.hidden = true;
  const champMessage = el("textarea", "val"); champMessage.rows = 2; champMessage.maxLength = 80;
  champMessage.placeholder = "Your message"; champMessage.setAttribute("aria-label", "Message to write");
  champMessage.style.cssText = "width:100%;box-sizing:border-box;resize:vertical";
  const hauteurTexte = { ligne: el("label", ""), champ: el("input", "val") };
  hauteurTexte.ligne.style.cssText = "display:block;margin-top:6px;font-size:13px";
  hauteurTexte.champ.type = "number"; hauteurTexte.champ.step = "1"; hauteurTexte.champ.value = String(saisie.texte.hauteur_mm);
  hauteurTexte.champ.style.cssText = "width:100%;box-sizing:border-box;margin-top:2px";
  hauteurTexte.ligne.append(document.createTextNode("Letter height (mm)"), hauteurTexte.champ);
  hauteurTexte.champ.min = "5"; hauteurTexte.champ.max = "200";
  hauteurTexte.champ.title = "Height of the capitals, 5 to 200 mm (15 mm or more reads best once dispensed)";
  const aideTexte = el("p", "hint", "Press on the table where the text starts (top-left), drag to adjust, then Confirm path.");
  aideTexte.style.margin = "4px 0 0";
  panneauTexte.append(champMessage, hauteurTexte.ligne, aideTexte);
  champMessage.addEventListener("input", () => { saisie.reglerTexte({ message: champMessage.value }); majUI(); });
  hauteurTexte.champ.addEventListener("input", () => {
    const h = Number(hauteurTexte.champ.value);
    if (Number.isFinite(h) && h > 0) { saisie.reglerTexte({ hauteur_mm: h }); majUI(); }
  });
  hauteurTexte.champ.addEventListener("change", () => { hauteurTexte.champ.value = String(saisie.texte.hauteur_mm); });
  outils.append(panneauTexte);
  // « Shapes ▸ » : un menu de formes géométriques. Le bouton garde toujours ce nom ; la forme active est surlignée DANS le menu.
  const bForme = el("button", "outil outil-forme"); bForme.type = "button";
  bForme.setAttribute("aria-haspopup", "true");
  const sousFormes = el("div", "sous-formes"); sousFormes.hidden = true;
  for (const [id, nom, touche] of FORMES) {
    const b = boutonOutil(id, nom, touche);
    b.addEventListener("click", () => { sousFormes.hidden = true; });
    sousFormes.append(b);
  }
  bForme.addEventListener("click", () => { sousFormes.hidden = !sousFormes.hidden; majUI(); });
  outils.append(bForme, sousFormes);
  const bPiece = el("button", "outil outil-demo", "Import part"); bPiece.type = "button";
  bPiece.title = "Open an STL file and create a bead on one of its faces"; bPiece.setAttribute("aria-label", "Import part");
  const fichierPiece = el("input"); fichierPiece.type = "file"; fichierPiece.accept = ".stl"; fichierPiece.hidden = true;
  const bImage = el("button", "outil outil-demo", "Import image"); bImage.type = "button";
  bImage.title = "Open a logo or a picture: its outlines become beads"; bImage.setAttribute("aria-label", "Import image");
  const fichierImage = el("input"); fichierImage.type = "file"; fichierImage.accept = "image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg"; fichierImage.hidden = true;
  outils.append(el("h4", "", "3D part"), bPiece, fichierPiece, el("h4", "", "Image"), bImage, fichierImage);
  const bDemo = el("button", "outil outil-demo", "Demo mode"); bDemo.type = "button";
  bDemo.title = "Table only, to hand the iPad to a prospect"; bDemo.setAttribute("aria-label", "Demo mode"); outils.append(el("h4", "", "Presentation"), bDemo);

  const zone = el("div", "zone"), cadre = el("div", "cadre"), plateauEl = el("div", "plateau");
  cadre.append(plateauEl); zone.append(cadre);

  const modes = el("div", "modes");
  const seg = el("div", "seg");
  const bNaviguer = el("button", "", "Navigate"), bDessiner = el("button", "", "Draw");
  for (const b of [bNaviguer, bDessiner]) b.type = "button";
  bNaviguer.addEventListener("click", () => { saisie.choisirMode("naviguer"); majUI(); });
  bDessiner.addEventListener("click", () => { saisie.choisirMode("dessiner"); majUI(); });
  seg.append(bNaviguer, bDessiner);
  const puceTrace = el("span", "chip"), bAnnuler = el("button", "btn sm", "Cancel"), bValider = el("button", "btn sm pri", "Confirm path");
  const bRetirer = el("button", "btn sm", "Undo point"), bFermer = el("button", "btn sm", "Close curve");
  bAnnuler.type = bValider.type = bRetirer.type = bFermer.type = "button"; bValider.style.padding = "0 16px";
  bRetirer.hidden = bFermer.hidden = true;
  // Annuler / rétablir tout le dessin (Ctrl+Z, Ctrl+Maj+Z) : libellé visible, raccourci en infobulle.
  const bUndo = el("button", "btn sm", "↶ Undo"), bRedo = el("button", "btn sm", "↷ Redo");
  bUndo.type = bRedo.type = "button";
  bUndo.setAttribute("aria-label", "Undo"); bRedo.setAttribute("aria-label", "Redo");
  bUndo.title = "Undo (Ctrl+Z)"; bRedo.title = "Redo (Ctrl+Shift+Z)";
  const annulerDessin = () => { if (projet.annuler()) { saisie.message = ""; majUI(); } };
  const retablirDessin = () => { if (projet.retablir()) { saisie.message = ""; majUI(); } };
  bUndo.addEventListener("click", annulerDessin); bRedo.addEventListener("click", retablirDessin);
  // Pièce posée : bascule entre le plateau (2D) et la pièce en 3D.
  const segVue = el("div", "seg seg-vue"), bTable = el("button", "", "Table"), b3d = el("button", "", "3D");
  bTable.type = b3d.type = "button"; segVue.append(bTable, b3d); segVue.hidden = true;
  bTable.addEventListener("click", () => { voir3d = false; majUI(); });
  b3d.addEventListener("click", () => { voir3d = true; majUI(); });
  modes.append(segVue, seg, bUndo, bRedo, puceTrace, bRetirer, bFermer, bAnnuler, bValider);
  const alerteZone = el("div", "alerte warn alerte-zone"); alerteZone.hidden = true; alerteZone.setAttribute("role", "status");
  zone.append(modes, alerteZone);

  const infos = el("div", "info"), puceTaille = el("span", "chip"), puceCurseur = el("span", "chip", "Cursor —");
  const legende = el("span", "chip legende-debit"), degrade = el("span", "degrade");
  degrade.style.background = `linear-gradient(90deg, ${[0, 2.5, 5, 7.5, 10].map(couleurTension).join(", ")})`;
  legende.append(document.createTextNode("Flow 0 V"), degrade, document.createTextNode("10 V"));
  infos.append(puceTaille, puceCurseur, legende); zone.append(infos);
  const zoomEl = el("div", "zoom");
  const bMoins = el("button", "", "−"), bPct = el("button", "mono"), bPlus = el("button", "", "+");
  for (const b of [bMoins, bPct, bPlus]) b.type = "button";
  bPct.style.cssText = "width:56px;font-size:12px"; bMoins.setAttribute("aria-label", "Zoom out"); bPlus.setAttribute("aria-label", "Zoom in");
  bPct.title = "Reset zoom";
  zoomEl.append(bMoins, bPct, bPlus); zone.append(zoomEl);

  // Languettes sur les bords du plateau : replier les outils (gauche) et/ou le panneau (droite) pour agrandir le plateau.
  const languette = (cote, classe, nom) => {
    const b = el("button", `languette ${cote}`); b.type = "button";
    const maj = () => {
      const ferme = racine.classList.contains(classe);
      b.textContent = (cote === "gauche") === ferme ? "›" : "‹";
      b.setAttribute("aria-label", `${ferme ? "Show" : "Collapse"} ${nom}`);
      b.title = `${ferme ? "Show" : "Collapse"} ${nom}`; b.setAttribute("aria-expanded", String(!ferme));
    };
    b.addEventListener("click", () => {
      const ferme = racine.classList.toggle(classe);
      try { localStorage.setItem(`atelier.${classe}`, ferme ? "1" : "0"); } catch { /* stockage indisponible : pas grave */ }
      maj(); majUI(); requestAnimationFrame(majUI);
    });
    try { racine.classList.toggle(classe, localStorage.getItem(`atelier.${classe}`) === "1"); } catch { /* idem */ }
    maj(); zone.append(b);
  };
  languette("gauche", "sans-outils", "the tools");
  languette("droite", "sans-panneau", "the panel");

  const panneau = el("aside", "panneau");
  const panneauContenu = el("div"), zoneAssistant = el("div");      // le panneau, ou l'assistant de hauteur à sa place
  const zonePiece = el("div"), vuePiece = el("div", "vue-piece"); vuePiece.hidden = true;
  panneau.append(panneauContenu, zoneAssistant, zonePiece); zone.append(vuePiece);
  const barre = el("div", "barre-action");
  // Mode démo : Effacer et Quitter (appui long) en haut du plateau, rappel de sécurité dans la barre du bas.
  const demoHaut = el("div", "demo-haut"); demoHaut.hidden = true;
  const bEffacer = el("button", "btn", "Clear"), bQuitter = el("button", "btn demo-quitter", "Exit (long press)");
  bEffacer.type = bQuitter.type = "button"; demoHaut.append(bEffacer, bQuitter); zone.append(demoHaut);
  const rappel = el("div", "demo-rappel"); rappel.hidden = true;
  const rappelTexte = el("b", "", "Area clear confirmed"), rappelRaison = el("small");
  rappel.append(rappelTexte, el("small", "", "hand on the emergency stop"), rappelRaison);
  const dlg = el("div", "demo-dialogue"); dlg.hidden = true; dlg.setAttribute("role", "dialog");
  const dlgBoite = el("div", "demo-boite"), dlgCase = el("input"); dlgCase.type = "checkbox";
  const dlgLabel = el("label", "securite"), dlgNote = el("p", "demo-note"), dlgErreur = el("p", "demo-erreur");
  dlgLabel.append(dlgCase, el("span", "", "Area clear, hand on the emergency stop"));
  const dlgOk = el("button", "btn pri", "Enter"), dlgAnnuler = el("button", "btn", "Cancel"), dlgBtns = el("div", "demo-boutons");
  dlgOk.type = dlgAnnuler.type = "button"; dlgOk.disabled = true; dlgBtns.append(dlgAnnuler, dlgOk);
  dlgBoite.append(el("h3", "", "Demo mode"), el("p", "", "Only the table is shown: the prospect draws, you run. To exit: long press on “Exit”."),
    dlgLabel, dlgNote, dlgErreur, dlgBtns);
  dlg.append(dlgBoite);
  racine.append(outils, zone, panneau, barre, dlg);
  conteneur.replaceChildren(racine);
  const elementChoisi = () => projet.etat().elements.find((x) => x.id === projet.etat().selection) || null;
  const lirePositionRobot = async () => {
    const pos = await appeler("/api/robot/position");
    const z = zDepuisPosition(pos);
    if (z.erreur) throw new Error(z.erreur);
    return { z: z.z, pos };
  };
  // Écart actuel de la pointe au-dessus de la surface (plateau + épaisseur, ou pièce), calculé par le serveur.
  const lireHauteurRobot = () => {
    return appeler("/api/hauteur-pointe", { methode: "POST", corps: surfaceEnvoyee(projet.etat()) });
  };
  let misEnAvant = null;                               // élément qu'on vient de dessiner : « Check with robot » mis en avant
  let voir3d = false, vueTraces = null;
  let imageFond = null, contours = null, placement = null;       // image de fond ; placement : "piece" | "image" | null (dessin en pause)
  const suiviPiece = creerSuiviPiece({ appeler, projet, getBrouillon: () => saisie.brouillon, onChange: () => majUI(), vue3dOuverte: () => voir3d });
  nettoyages.push(() => suiviPiece.demonter());
  const panneauVue = monterPanneau(panneauContenu, {
    onEditionPiece: (v) => { placement = v ? "piece" : null; projet.selectionner(null); majUI(); },
    getImageFond: () => (imageFond ? { nom: imageFond.nom, largeur_mm: imageFond.pose.largeur_mm, hauteur_mm: hauteurImage(imageFond), verifiee: imageFond.verifiee } : null),
    onImage: (action) => actionImage(action),
    onVerifierPosition: (type) => ouvrirVerif(type),
    getPlacement: () => (placement === "piece" ? { titre: "Place the part", aide: "Drag it, turn it with the round handle.", exact: true, fini: () => { placement = null; majUI(); } }
      : placement === "image" ? { titre: "Place the image", aide: "Drag it, pull a corner to resize it.", exact: false, fini: () => { placement = null; majUI(); } } : null),
    projet, pinceau, getPlateau: () => plateau, lireZRobot: async () => (await lireHauteurRobot()).hauteur_mm,
    getPeinture: () => saisie.peinture, onPeinture: (actif) => basculerPeinture(actif),
    getPointChoisi: () => pointChoisi, onPointChoisi: (index) => { const e = elementChoisi(); pointChoisi = e && index !== null ? { id: e.id, index } : null; majUI(); },
    getMisEnAvant: () => misEnAvant, onAssistant: (id) => ouvrirAssistant(id),
    getRefus: () => suiviPiece.refus(), getErreurPiece: () => suiviPiece.erreur(), 
    onNoeud: (i) => { noeudProfil = i; canvas.rendre(); },
  }), barreVue = monterBarre(barre, {
    projet, store, appeler, getCalibre: () => plateau.calibre, getVitesseApproche: () => (config && config.vitesse_approche_mm_s) || 30,
    getZDeplacement: () => zDeplacementApproche(config, projet.etat()),
    getZero: () => !!(config && config.calibration && config.calibration.plan_z),
    onVerrou: (v) => { racine.classList.toggle("verrou", v); if (v) { saisie.annulerBrouillon(); finAppui(); } majUI(); },
    onPosition: (p) => { positionDirecte = p; canvas.rendre(); },
  });

  barre.prepend(rappel);

  // ---------------------------------------------------------------- mode démo
  function ouvrirDialogueDemo() {
    dlgCase.checked = false; dlgOk.disabled = true; dlgErreur.textContent = "";
    dlgNote.textContent = projet.modifie() ? "The current drawing is set aside: it comes back when you exit." : "";
    dlg.hidden = false; dlgCase.focus();
  }
  function entrerDemo() {
    const ok = peutEntrer({ enCours: barreVue.enCours(), aUnePiece: !!projet.etat().piece });
    if (!ok.ok) { dlgErreur.textContent = ok.raison; return; }
    dlg.hidden = true;
    demo.entrer(); definirGarde(true); saisie.activerDemo(true); barreVue.definirDemo(true);
    vue = vueInitiale(); noeudProfil = -1;
    racine.classList.add("demo"); document.body.dataset.demo = "1";
    demoHaut.hidden = rappel.hidden = false;
    majUI();
  }
  function sortirDemo() {
    definirGarde(false); saisie.activerDemo(false); barreVue.definirDemo(false); demo.sortir();
    racine.classList.remove("demo"); delete document.body.dataset.demo;
    demoHaut.hidden = rappel.hidden = true; bQuitter.classList.remove("appui");
    majUI();
  }
  const appuiLong = creerAppuiLong({ peutValider: () => peutQuitter({ enCours: barreVue.enCours() }).ok, onValide: sortirDemo });
  const finAppui = () => { appuiLong.fin(); bQuitter.classList.remove("appui"); };
  bDemo.addEventListener("click", ouvrirDialogueDemo);
  dlgCase.addEventListener("change", () => { dlgOk.disabled = !dlgCase.checked; });
  dlgOk.addEventListener("click", () => { if (dlgCase.checked) entrerDemo(); });
  dlgAnnuler.addEventListener("click", () => { dlg.hidden = true; });
  bEffacer.addEventListener("click", () => {
    if (barreVue.enCours()) return;
    projet.nouveau(projet.etat().recette); saisie.message = ""; majUI();
  });
  bQuitter.addEventListener("pointerdown", () => {
    const ok = peutQuitter({ enCours: barreVue.enCours() });
    if (!ok.ok) { saisie.message = "Cannot exit: " + ok.raison.toLowerCase(); majUI(); return; }
    bQuitter.classList.add("appui"); appuiLong.debut();
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) bQuitter.addEventListener(ev, finAppui);
  bQuitter.addEventListener("contextmenu", (e) => e.preventDefault());

  // ---------------------------------------------------------------- affichage
  const position = () => {
    if (positionDirecte) return positionDirecte;
    const e = store.courant();
    return positionVersPlateau(config && config.calibration, e && e.robot && e.robot.position);
  };
  const canvas = monterCanvas(plateauEl, {
    getImage: () => (imageFond ? { url: imageFond.url, u: imageFond.pose.u, v: imageFond.pose.v, largeur_mm: imageFond.pose.largeur_mm,
      hauteur_mm: hauteurImage(imageFond), contours: contours ? contours.contours() : [] } : null),
    onImage: (u, v) => !!contours && contours.basculer(u, v),
    getManip: () => (placement === "image" ? manipImage() : placement === "piece" ? manipPiece() : null),
    getPause: () => !!placement || !!contours,
    getPlateau: () => plateau, getProjet: () => projet, getVue: () => vue,
    getRelief: () => suiviPiece.relief(), getRefus: () => suiviPiece.refus(),
    getBrouillon: () => saisie.brouillon, getArrets: () => {
      const e = elementChoisi();
      return e ? { liste: arretsAssistant(e), courant: assistant ? assistant.index() : -1 } : null;
    }, getPinceau: () => (saisie.peinture ? { rayonMm: pinceau.tailleMm / 2, durete: pinceau.durete } : null), getPosition: position, getNoeud: () => noeudProfil, saisie,
    onChange: () => { majUI(); },
    onCurseur: ([u, v]) => { puceCurseur.textContent = `Cursor ${decimale(u, 1)} · ${decimale(v, 1)}`; },
    onMolette: (facteur, centre) => { if (demo.actif()) return; vue = zoomerAutour(plateau, vue, facteur, centre); majUI(); },
  });

  function majUI() {
    const dims = `${decimale(plateau.largeur, 0)} × ${decimale(plateau.profondeur, 0)} mm`;
    puceTaille.textContent = plateau.calibre ? `Table ${dims}` : `Travel ${dims} · not calibrated`;
    panneauTexte.hidden = saisie.outil !== "texte";
    for (const [id, b] of boutonsOutils) { b.classList.toggle("on", saisie.outil === id); b.setAttribute("aria-pressed", String(saisie.outil === id)); }
    {
      const forme = FORMES.find(([id]) => id === saisie.outil);
      bForme.replaceChildren(document.createTextNode(`Shapes ${sousFormes.hidden ? "▸" : "▾"}`));
      bForme.title = "Geometric shapes: Rectangle, Circle, Spiral, Sine wave"; bForme.setAttribute("aria-label", "Shapes");
      bForme.classList.toggle("on", !!forme); bForme.setAttribute("aria-expanded", String(!sousFormes.hidden));
      if (pointChoisi && pointChoisi.id !== projet.etat().selection) pointChoisi = null;
      const sel = elementChoisi();
      if (saisie.peinture && (!sel || sel.type !== "cordon")) saisie.peinture = false;
    }
    bNaviguer.setAttribute("aria-pressed", String(saisie.mode === "naviguer")); bDessiner.setAttribute("aria-pressed", String(saisie.mode === "dessiner"));
    bNaviguer.classList.toggle("on", saisie.mode === "naviguer");
    bDessiner.classList.toggle("on", saisie.mode === "dessiner");
    bDessiner.disabled = saisie.outil === "selection";
    bUndo.disabled = !projet.peutAnnuler() || demo.actif(); bRedo.disabled = !projet.peutRetablir() || demo.actif();
    const brouillon = !!saisie.brouillon;
    puceTrace.hidden = bAnnuler.hidden = bValider.hidden = !brouillon;
    const courbe = brouillon && saisie.brouillon.outil === "courbe";          // boutons propres à la courbe en cours
    bRetirer.hidden = !courbe;
    bFermer.hidden = !courbe || saisie.brouillon.pointsCles.length < 3;
    if (courbe) bFermer.textContent = saisie.brouillon.ferme ? "Open curve" : "Close curve";
    puceTrace.textContent = saisie.texteBandeau();
    alerteZone.hidden = !saisie.message;
    alerteZone.textContent = saisie.message;
    bPct.textContent = `${Math.round(boiteVue(plateau, vue).w ? (plateau.largeur / boiteVue(plateau, vue).w) * 100 : 100)} %`;
    saisie.selection = projet.etat().selection;
    if (saisie.selection !== derniereSelection) {
      derniereSelection = saisie.selection; noeudProfil = -1;
      if (misEnAvant !== saisie.selection) misEnAvant = null;      // la mise en avant ne survit pas à un changement de sélection
      saisie.peinture = false;                                     // « Paint » vaut pour l'élément où on l'a activé
    }
    bPiece.disabled = demo.actif() || barreVue.enCours();
    if (piece && (demo.actif() || barreVue.enCours())) fermerPiece();
    if (contours && (demo.actif() || barreVue.enCours())) fermerContours();
    if (placement && (demo.actif() || barreVue.enCours() || (placement === "piece" && !projet.etat().piece))) placement = null;
    if (hauteur && verifCle !== null && verifCle !== cleVerif()) { fermerHauteur(); saisie.message = "The part or image changed: check its position again."; }
    if (assistant && assistantAFermer({ demo: demo.actif(), selection: projet.etat().selection, assistantId })) fermerAssistant();
    suiviPiece.suivre();
    majVue3d();
    if (hauteur && (demo.actif() || barreVue.enCours())) fermerHauteur();
    if (hauteur) hauteur.rendre(); else if (assistant) assistant.rendre(); else panneauVue.rendre();
    barreVue.rendre();
    if (demo.actif()) rappelRaison.textContent = barreVue.etatLancer().raison;
    canvas.rendre();
  }

  function majVue3d() {
    // la vue 3D est toujours proposée (plateau seul, épaisseur ou pièce STL), sauf en démo et pendant l'import d'une pièce
    const p = projet.etat().piece, possible = !demo.actif() && !piece, cle = cleVue3d(p);
    segVue.hidden = !possible; if (!possible) voir3d = false;
    bTable.classList.toggle("on", !voir3d); b3d.classList.toggle("on", voir3d);
    bTable.setAttribute("aria-pressed", String(!voir3d)); b3d.setAttribute("aria-pressed", String(voir3d));
    if (vueTraces && (!voir3d || vueTraces.id !== cle)) fermerVue3d();
    if (voir3d && !vueTraces) {
      vuePiece.hidden = false;
      vueTraces = { id: cle, ...monterVueTraces(vuePiece, { appeler, projet, suivi: suiviPiece, getPlateau: () => plateau,
        onPoint: (u, v) => { saisie.ajouterPointCourbe(u, v); majUI(); },
        ajouteDesPoints: () => saisie.outil === "courbe",
        onCordon: (b) => {
          if (b.chemin.some(([u, v]) => u < 0 || v < 0 || u > plateau.largeur || v > plateau.profondeur)) { saisie.message = "This border goes outside the table: move the part."; majUI(); return; }
          saisie.choisirOutil("selection"); const [id] = projet.ajouter([b]); misEnAvant = id; majUI();
        } }) };
    }
    if (vueTraces) vueTraces.rendre();
  }
  function fermerVue3d() {
    if (!vueTraces) return;
    const v = vueTraces; vueTraces = null;
    v.demonter(); if (!piece) vuePiece.hidden = true;
  }
  nettoyages.push(fermerVue3d);

  bRetirer.addEventListener("click", () => { saisie.retirerDernierPointBrouillon(); majUI(); });
  bFermer.addEventListener("click", () => { saisie.fermerBrouillon(!saisie.brouillon.ferme); majUI(); });
  bAnnuler.addEventListener("click", () => { saisie.annulerBrouillon(); saisie.message = ""; majUI(); });
  bValider.addEventListener("click", () => {
    const r = saisie.validerBrouillon();
    if (r.ok) {
      const ids = projet.ajouter(r.elements); misEnAvant = ids.length === 1 ? ids[0] : null;
      if (r.texte && ids.length > 1) projet.selectionnerPlusieurs(ids);       // tout le message sélectionné : Delete l'efface d'un coup
    } else saisie.message = r.message;
    majUI();
  });
  // Assistant de hauteur « Check with robot » : remplace le panneau tant qu'il est ouvert (voir atelier/assistant-z.js).
  let assistant = null, assistantId = null;
  function ouvrirAssistant(id) {
    fermerAssistant(); fermerPiece(); fermerHauteur(); fermerContours(); placement = null;
    misEnAvant = null; saisie.peinture = false;
    projet.selectionner(id); assistantId = id;
    assistant = monterAssistant(zoneAssistant, { store, appeler, projet, id, getCalibre: () => plateau.calibre,
      onArret: () => canvas.rendre(), onFermer: () => { fermerAssistant(); majUI(); } });
    panneauContenu.hidden = true;
    majUI();
  }
  function fermerAssistant() {
    if (!assistant) return;
    const a = assistant; assistant = null;
    a.demonter(); panneauContenu.hidden = false;
  }
  nettoyages.push(fermerAssistant);
  // « Check position with robot » (atelier/verif-position.js) : la pièce ou l'image, coins A puis B ; remplace le panneau.
  let hauteur = null, verifCle = null;
  // ce qui fixe les coins visés : si la pièce ou l'image bouge (Ctrl+Z compris), la vérification en cours ne vaut plus
  const cleVerif = () => { const p = projet.etat().piece; return JSON.stringify([p && p.id, p && p.pose, imageFond && imageFond.pose]); };
  function ouvrirVerif(type) {
    fermerAssistant(); fermerPiece(); fermerHauteur(); fermerContours(); placement = null; projet.selectionner(null);
    const p = projet.etat().piece;
    if (type === "piece" && !p) return;
    const coins = type === "piece" ? empreintePiece(p) : imageFond ? coinsImage(imageFond) : null;
    if (!coins) return;
    // Tant que la pièce réelle n'est pas à sa place, on ne se fie pas au relief local : la pointe reste 3 mm au-dessus du
    // SOMMET de la pièce (comme une épaisseur égale à sa hauteur), même là où le dessin ne montre pas de matière.
    const surface = type === "piece" ? () => ({ epaisseur_mm: Math.min(100, p.hauteur_max) }) : () => surfaceEnvoyee(projet.etat());
    verifCle = cleVerif();
    hauteur = monterVerifPosition(zoneAssistant, { store, appeler, getCalibre: () => plateau.calibre,
      titre: type === "piece" ? "Check the part position" : "Check the image position", coins: [coins[0], coins[2]],
      surface, getHauteurDeplacement: () => projet.etat().recette.hauteur_deplacement_mm,
      onFini: () => { if (type === "piece") projet.marquerPieceVerifiee(); else if (imageFond) imageFond.verifiee = true; fermerHauteur(); majUI(); },
      onFermer: () => { fermerHauteur(); majUI(); } });
    panneauContenu.hidden = true;
    majUI();
  }
  function fermerHauteur() {
    verifCle = null;
    if (!hauteur) return;
    const h = hauteur; hauteur = null;
    h.demonter(); panneauContenu.hidden = false;
    appeler("/api/config").then((c) => { if (!demonte) config = c; }).catch(() => {});
  }
  nettoyages.push(fermerHauteur);
  // Import d'une pièce STL : la vue 3D recouvre le plateau et son panneau remplace celui de droite (atelier/piece-panneau.js).
  // Pièce posée, panneau « Part » déplié : glisser = déplacer, poignée ronde = tourner (une étape d'annulation par geste).
  function manipPiece() {
    const p = projet.etat().piece;
    if (!p || demo.actif()) return null;
    const xs = p.empreinte.map((q) => q[0]), ys = p.empreinte.map((q) => q[1]);
    return {
      echelle: false, rotation: true,
      etat: () => { const q = projet.etat().piece; return { u: q.pose.u, v: q.pose.v, angle: q.pose.angle_deg,
        demiL: (Math.max(...xs) - Math.min(...xs)) / 2, demiP: (Math.max(...ys) - Math.min(...ys)) / 2 }; },
      appliquer: (e) => projet.reglerPose({ u: e.u, v: e.v, angle_deg: e.angle }, plateau),
      debut: () => projet.debutGeste(), fin: () => projet.finGeste(),
    };
  }

  // Image de fond (atelier/image-panneau.js) : posée pour dessiner par-dessus, verrouillée ; « Move / resize » la déverrouille ;
  // les contours ne se font qu'à la demande (« Outlines from the image… »). Une image choisie ici n'est qu'un affichage
  // temporaire, jamais enregistré : elle masque celle de la recette (posée par le MCP, `idRecette`) sans la toucher.
  let chargementImage = null;                          // identifiant en cours de lecture, ou illisible (pas de nouvel essai)
  async function chargerImageRecette(id) {
    chargementImage = id;
    try {
      const reponse = await fetch(`/api/images/${id}`);
      if (!reponse.ok) throw new Error();
      const image = await lireImage(await reponse.blob());
      const voulue = projet.etat().image_fond;
      chargementImage = null;
      // projet changé entre-temps, ou image choisie ici : la lecture est abandonnée
      if (demonte || !voulue || voulue.id !== id || (imageFond && !imageFond.idRecette)) { URL.revokeObjectURL(image.url); return; }
      if (imageFond) URL.revokeObjectURL(imageFond.url);
      imageFond = { ...image, nom: "Recipe image", verifiee: false, idRecette: id,
        pose: { u: voulue.u, v: voulue.v, largeur_mm: voulue.largeur_mm } };
    } catch (_) { saisie.message = "The picture of this recipe cannot be loaded."; }
    if (!demonte) majUI();
  }
  function suivreImageRecette() {
    if (imageFond && !imageFond.idRecette) return;
    const voulue = projet.etat().image_fond;
    if (voulue) {
      if ((!imageFond || imageFond.idRecette !== voulue.id) && chargementImage !== voulue.id) chargerImageRecette(voulue.id);
      return;
    }
    chargementImage = null;
    if (!imageFond) return;
    fermerContours(); URL.revokeObjectURL(imageFond.url); imageFond = null;
    if (placement === "image") placement = null;
    majUI();
  }
  async function ouvrirImage(fichier) {
    fermerContours(); fermerAssistant(); fermerHauteur(); saisie.annulerBrouillon(); saisie.peinture = false;
    try {
      const img = await creerImageFond(fichier, plateau);
      if (demonte) return;
      if (imageFond) URL.revokeObjectURL(imageFond.url);
      imageFond = img; placement = "image"; projet.selectionner(null);
    } catch (_) { saisie.message = "This image cannot be read: use a PNG, JPEG, WebP or SVG file."; }
    majUI();
  }
  function manipImage() {
    if (!imageFond || demo.actif()) return null;
    return {
      echelle: true, rotation: false,
      etat: () => ({ u: imageFond.pose.u, v: imageFond.pose.v, demiL: imageFond.pose.largeur_mm / 2, demiP: hauteurImage(imageFond) / 2, angle: 0 }),
      appliquer: (e) => {
        imageFond.pose = { u: e.u, v: e.v, largeur_mm: Math.max(5, e.demiL * 2) }; imageFond.verifiee = false;
        if (imageFond.idRecette) projet.reglerImageFond({ id: imageFond.idRecette, ...imageFond.pose });
        majUI();
      },
    };
  }
  function actionImage(action) {
    if (!imageFond) return;
    if (action === "placer") { placement = "image"; projet.selectionner(null); }
    else if (action === "retirer") {
      const deLaRecette = !!imageFond.idRecette;
      fermerContours(); URL.revokeObjectURL(imageFond.url); imageFond = null; placement = null;
      if (deLaRecette) projet.reglerImageFond(false); else suivreImageRecette();      // l'image de la recette réapparaît
    }
    else if (action === "contours") {
      fermerContours(); fermerAssistant(); fermerHauteur(); placement = null; projet.selectionner(null);
      contours = monterContoursPanneau(zonePiece, { image: imageFond, getPlateau: () => plateau, onChange: () => canvas.rendre(),
        onCreer: (cordons) => { const ids = projet.ajouter(cordons); fermerContours(); saisie.message = `${ids.length} bead(s) created from the image.`; majUI(); },
        onFermer: () => { fermerContours(); majUI(); } });
      panneauContenu.hidden = true;
    }
    majUI();
  }
  function fermerContours() {
    if (!contours) return;
    const c = contours; contours = null;
    c.demonter(); panneauContenu.hidden = false;
  }
  const fermerImage = fermerContours;
  bImage.addEventListener("click", () => fichierImage.click());
  fichierImage.addEventListener("change", () => { const f = fichierImage.files[0]; fichierImage.value = ""; if (f) ouvrirImage(f); });
  nettoyages.push(fermerContours, () => { if (imageFond) URL.revokeObjectURL(imageFond.url); });

  let piece = null;
  function ouvrirPiece(fichier) {
    fermerImage(); fermerPiece(); fermerAssistant(); fermerHauteur(); saisie.annulerBrouillon(); saisie.peinture = false;
    voir3d = false; fermerVue3d();
    panneauContenu.hidden = true; vuePiece.hidden = false;
    piece = monterPiecePanneau(zonePiece, { appeler, fichier, plateau, conteneurVue: vuePiece,
      onPoser: (p) => { fermerPiece(); saisie.choisirOutil("selection"); projet.selectionner(null); projet.poserPiece(p); placement = "piece"; majUI(); },
      onFermer: () => { fermerPiece(); majUI(); } });
    majUI();
  }
  function fermerPiece() {
    if (!piece) return;
    const p = piece; piece = null;
    p.demonter(); vuePiece.hidden = true; panneauContenu.hidden = false;
  }
  bPiece.addEventListener("click", () => fichierPiece.click());
  fichierPiece.addEventListener("change", () => { const f = fichierPiece.files[0]; fichierPiece.value = ""; if (f) ouvrirPiece(f); });
  nettoyages.push(fermerPiece);
  // « Paint » : le pinceau de débit agit sur le cordon sélectionné (le plateau peint au lieu de déplacer).
  function basculerPeinture(actif = !saisie.peinture) {
    const e = elementChoisi();
    saisie.peinture = !!actif && !!e && e.type === "cordon" && !demo.actif();
    majUI();
  }
  const zoomBouton = (facteur) => () => {
    const b = boiteVue(plateau, vue);
    vue = zoomerAutour(plateau, vue, facteur, [b.x + b.w / 2, b.y + b.h / 2]); majUI();
  };
  bMoins.addEventListener("click", zoomBouton(1 / 1.5)); bPlus.addEventListener("click", zoomBouton(1.5));
  bPct.addEventListener("click", () => { vue = vueInitiale(); majUI(); });

  // Raccourcis : V P C U L R O S N B choisissent l'outil, Suppr / Retour arrière supprime la sélection. Jamais Échap (= ARRÊT).
  function touche(e) {
    if (piece || demo.actif() || racine.classList.contains("verrou") || e.defaultPrevented || saisieTexte(e)) return;
    // Ctrl/Cmd+Z = annuler, Ctrl/Cmd+Maj+Z ou Ctrl+Y = rétablir (répétition permise). Pendant un tracé, Ctrl+Z retire le
    // dernier point de la courbe en cours et ne touche pas au dessin validé.
    // e.key et non e.code : sur un clavier AZERTY, la touche Z n'est pas à la place de KeyZ.
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey, k = (e.key || "").toLowerCase();
    if (mod && k === "a" && !saisie.brouillon) { e.preventDefault(); projet.toutSelectionner(); return; }
    if (mod && (k === "z" || k === "y")) {
      e.preventDefault();
      const refaire = k === "y" || e.shiftKey;
      if (saisie.brouillon) { if (!refaire && saisie.brouillon.outil === "courbe") { saisie.retirerDernierPointBrouillon(); majUI(); } return; }
      if (refaire) retablirDessin(); else annulerDessin();
      return;
    }
    // Barre d'espace maintenue : la souris déplace la vue. Pas quand un bouton ou une case a le focus (Espace les active).
    if (e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target && e.target.closest && e.target.closest("button, input, select, a"))) {
      e.preventDefault(); saisie.espace = true; return;
    }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const outil = outilDepuisTouche(e);
    if (outil) { e.preventDefault(); saisie.choisirOutil(outil); majUI(); return; }
    if (e.code === "KeyB") { e.preventDefault(); basculerPeinture(); return; }       // B : bascule « Paint » sur le cordon sélectionné
    if ((e.code === "Delete" || e.code === "Backspace") && projet.selectionnes().length) {
      e.preventDefault(); projet.supprimerSelection();
    }
  }
  window.addEventListener("keydown", touche); nettoyages.push(() => window.removeEventListener("keydown", touche));
  const relache = (e) => { if (e.code === "Space") saisie.espace = false; };
  const perdu = () => { saisie.espace = false; };
  window.addEventListener("keyup", relache); window.addEventListener("blur", perdu);
  nettoyages.push(() => { window.removeEventListener("keyup", relache); window.removeEventListener("blur", perdu); });

  nettoyages.push(projet.abonner(majUI), projet.abonner(() => { if (demo.peutSauvegarder()) sauvegarder(projet); }), store.abonner(majUI));
  nettoyages.push(projet.abonner(suivreImageRecette));
  suivreImageRecette();
  const demande = prendre();
  if (demande) barreVue.inviter(demande);
  window.addEventListener("resize", majUI); nettoyages.push(() => window.removeEventListener("resize", majUI));

  // Disposition de la zone : barre des modes / infos / zoom AU-DESSUS et EN DESSOUS du plateau, ou SUR LES CÔTÉS si l'écran est
  // assez large (le plateau est alors limité par la hauteur : les côtés sont libres et il peut prendre toute la hauteur).
  const LARGEUR_COTE = 206, HAUTEUR_BANDES = 100, MARGE_X = 68, MARGE_Y = 32;
  function choisirDisposition() {
    const L = zone.clientWidth - MARGE_X, H = zone.clientHeight - MARGE_Y;
    if (L <= 0 || H <= 0) return;
    const r = plateau.largeur / plateau.profondeur;
    const enBandes = Math.min(L, (H - HAUTEUR_BANDES) * r), surLesCotes = Math.min(L - 2 * LARGEUR_COTE, H * r);
    const lateral = surLesCotes > enBandes + 8;
    if (lateral !== zone.classList.contains("lateral")) { zone.classList.toggle("lateral", lateral); majUI(); }
  }
  if (typeof ResizeObserver === "function") {
    const obs = new ResizeObserver(choisirDisposition); obs.observe(zone); nettoyages.push(() => obs.disconnect());
  }
  majUI();

  // Anciennes hauteurs en Z absolus : converties dès que le zéro du plateau est mesuré, et l'opérateur le voit.
  function convertirAnciensZ(cfg) {
    const r = projet.convertirAnciensZ(cfg && cfg.calibration);
    if (!r.converti) return false;
    saisie.message = "Heights converted from the old absolute Z (assuming the same needle): check them before running." +
      (r.ajustes ? ` ${r.ajustes} value(s) were below the table and were set to the minimum.` : "");
    return true;
  }

  // Vitesse, hauteurs par défaut et latence : celles du Banc, toujours (même une recette enregistrée avec d'autres valeurs ;
  // le projet devient alors « non enregistré »). Les éléments qui ont leur propre hauteur de dépose la gardent.
  function alignerSurBanc(cfg) {
    const ecarts = ecartsAuBanc(projet.etat().recette, cfg);
    if (!ecarts) return false;
    const avant = JSON.stringify(projet.etat().recette);
    projet.modifierRecette(ecarts, { historique: false });
    return JSON.stringify(projet.etat().recette) !== avant;
  }

  // Aiguille du Banc : l'aperçu la suit, et une hauteur enregistrée avec une autre aiguille est à refaire.
  const lireAiguille = () => appeler("/api/aiguille").then((a) => {
    if (demonte) return;
    const avant = suiviPiece.aiguille(), piece = projet.etat().piece;
    suiviPiece.definirAiguille(a); projet.verifierAiguille(a.empreinte);
    if (!avant || avant.empreinte !== a.empreinte || avant.enregistree !== a.enregistree || projet.etat().piece !== piece) majUI();
  }).catch(() => { /* on réessaie au prochain tour */ });

  // Page déjà ouverte (iPad pendant que la calibration se fait ailleurs) : la config est relue régulièrement.
  const minuteurZ = setInterval(() => {
    if (demonte || document.hidden) return;
    appeler("/api/config").then((cfg) => {
      if (demonte) return;
      config = cfg;
      const a = convertirAnciensZ(cfg), b = alignerSurBanc(cfg);
      if (a || b) majUI();
    }).catch(() => { /* on réessaie au prochain tour */ });
    lireAiguille();
  }, 4000);
  nettoyages.push(() => clearInterval(minuteurZ));

  appeler("/api/config").then((cfg) => {
    if (demonte) return;
    config = cfg; plateau = plateauDepuisConfig(cfg); saisie.plateau = plateau;
    if (nouveau && !projet.restaure) projet.modifierRecette(recetteInitiale(cfg), { historique: false });
    convertirAnciensZ(cfg);
    alignerSurBanc(cfg);
    majUI();
  }).catch(() => { /* configuration illisible : course par défaut, puce « non calibré » */ });

  lireAiguille();

  if (location.search.includes("debug")) window.__atelier = { projet, saisie, plateau: () => plateau };

  return () => { demonte = true; finAppui(); if (demo.actif()) sortirDemo(); delete document.body.dataset.demo; barreVue.fermer(); nettoyages.forEach((f) => f()); conteneur.replaceChildren(); };
}
