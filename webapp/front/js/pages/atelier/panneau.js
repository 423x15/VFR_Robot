// Panneau de droite de l'Atelier, en deux vues (comme les Réglages de l'iPad) :
//  - vue LISTE (rien de sélectionné) : les éléments en lignes compactes, puis la recette repliée en une ligne ;
//  - vue ÉLÉMENT (un élément touché) : seulement CET élément — Flow (graphe + pinceau), Height (assistant), Shape, puis ses
//    réglages par défaut repliés en une ligne grise.
// Les valeurs saisies passent par les bornes du magasin (projet.js) ; un champ en cours d'édition n'est jamais réécrit.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { indexDepuisY, reglagesEffectifs, longueurChemin, nomElement, surfaceNommee } from "./modele.js";
import { monterGraphe } from "./graphe.js";
import { profilParDefaut, profilPersoDepuis } from "./profils.js";
import { borneesPinceau } from "./peinture.js";
import { estRectangle } from "./projet.js";
import { courbeZ, alerteHauteur } from "./hauteur.js";
import { arretsAssistant, dessinerProfilZ } from "./assistant-z.js";
import { estFerme, parcoursRemplissage } from "./remplissage.js";
import { recouvrementEffectif } from "./recouvrement.js";

const NS = "http://www.w3.org/2000/svg";
const noeudSvg = (nom, attrs) => { const n = document.createElementNS(NS, nom); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const NOMS_PROFILS = { constant: "Constant", rampe: "Ramp", sinus: "Sine", perso: "Custom", peinture: "Painted" };
// Réglages du pinceau : [libellé, unité, pas, clé, affichage, lecture].
const REGLAGES_PINCEAU = [
  ["Flow", "V", "0.1", "v", (x) => x, (x) => x], ["Size", "mm", "1", "tailleMm", (x) => x, (x) => x],
  ["Hardness", "%", "5", "durete", (x) => x * 100, (x) => x / 100], ["Strength", "%", "5", "force", (x) => x * 100, (x) => x / 100],
];

// Options : pinceau (objet modifié en place), getPeinture/onPeinture (bouton Paint), getPointChoisi/onPointChoisi (point clé
// touché d'une courbe), getMisEnAvant (id de l'élément qu'on vient de dessiner), onAssistant(id), onNoeud, lireZRobot.
export function monterPanneau(racine, { projet, pinceau, getPeinture = () => false, onPeinture = () => {}, getPointChoisi = () => null, getRefus = () => [], getErreurPiece = () => "",
  onPointChoisi = () => {}, getMisEnAvant = () => null, getPlateau = () => null, onAssistant = () => {}, onNoeud = () => {}, lireZRobot = null, onEditionPiece = () => {},
  getImageFond = () => null, onImage = () => {}, onVerifierPosition = () => {}, getPlacement = () => null }) {
  // Fil d'Ariane en tête : on sait toujours où l'on est (Project, un élément, le placement d'une pièce ou d'une image).
  const blocAriane = el("div", "ariane"), cheminAriane = el("div", "chemin"), titreAriane = el("h3", "");
  blocAriane.append(cheminAriane, titreAriane);
  const blocListe = el("div", "bloc"), blocElement = el("div", "bloc vue-element"), blocRecette = el("div", "bloc bloc-recette");
  const blocHauteurs = el("div", "bloc bloc-hauteurs"), blocImage = el("div", "bloc"), blocPlacement = el("div", "bloc");
  blocRecette.style.borderBottom = "0";
  // Épaisseur au-dessus de la liste : ce qui est posé sur le plateau (image, pièce, carton) d'abord, puis les éléments
  // (une image peut en créer des dizaines : sous la liste, le champ sortait de l'écran).
  racine.replaceChildren(blocAriane, blocImage, blocHauteurs, blocListe, blocRecette, blocElement, blocPlacement);
  let ongletEl = "forme";                            // onglet de la vue élément : forme | debit | hauteur

  let signatureListe = null, cleElement = null, actualisations = [], actualisationsRecette = [];
  let recetteOuverte = false, recetteConstruite = false;

  // Ligne « libellé + champ + unité » ; `lire()` donne la valeur affichée, `ecrire(v)` la commet (change = Entrée ou sortie du champ).
  function champ(libelle, { lire, ecrire, unite, pas = "0.1", texte = false, heritage = null, robotZ = false }) {
    const ligne = el("div", "champ"), label = el("label", "", libelle);
    const saisie = el("input", "val"); saisie.type = texte ? "text" : "number";
    saisie.setAttribute("aria-label", libelle);
    if (!texte) saisie.step = pas;
    const droite = el("div"); droite.style.cssText = "display:flex;align-items:center";
    droite.append(saisie); if (unite) droite.append(el("span", "unite", unite));
    let erreurZ = null, ligneRobot = null;
    if (robotZ && lireZRobot) {                                          // « Robot height » : écart actuel de la pointe à la surface
      const b = el("button", "btn sm robot-z", "Robot height"); b.type = "button"; b.title = "Copy here how high the robot's tip is right now";
      erreurZ = el("div", "hint err"); erreurZ.hidden = true;
      b.addEventListener("click", async () => {
        try { erreurZ.hidden = true; saisie.value = await lireZRobot(); saisie.dispatchEvent(new Event("change")); }
        catch (e) { erreurZ.textContent = e.message || String(e); erreurZ.hidden = false; }
      });
      ligneRobot = el("div", "lire-z");
      ligneRobot.append(b, el("small", "hint", "Bring the tip to the right height first (Check with robot, or the pad in Manual), then press to copy it here."));
    }
    ligne.append(label, droite);
    const pastille = el("span", "heritage", "default"); pastille.title = "Inherited from the recipe"; label.append(pastille);
    const lien = el("button", "lien", "Back to default"); lien.type = "button"; lien.hidden = true;
    saisie.addEventListener("change", () => ecrire(texte ? saisie.value : Number(saisie.value)));
    lien.addEventListener("click", () => heritage.revenir());
    const actualiser = () => {
      if (document.activeElement !== saisie) saisie.value = lire();
      const herite = heritage ? heritage.herite() : false;
      pastille.hidden = !herite; lien.hidden = !heritage || herite;
    };
    actualiser();
    const noeud = el("div"); noeud.append(ligne); if (ligneRobot) noeud.append(ligneRobot); if (erreurZ) noeud.append(erreurZ); if (heritage) noeud.append(lien);
    return { noeud, actualiser };
  }
  const bouton = (libelle, action, classe = "btn sm", info = "") => {
    const b = el("button", classe, libelle); b.type = "button";
    if (info) b.title = info;
    b.addEventListener("click", action);
    return b;
  };
  const rangee = (...noeuds) => { const r = el("div", "rangee"); r.append(...noeuds); return r; };
  const section = (titre) => { const s = el("section", "section-el"); s.append(el("h5", "", titre)); return s; };

  // ---------------------------------------------------------------- vue liste
  function rendreListe() {
    const { selection, groupe = [] } = projet.etat();
    const resumes = projet.resumes();
    // Le sondage d'état rappelle rendre() chaque seconde : ne pas reconstruire une liste identique (un glisser en cours serait perdu).
    const signature = JSON.stringify([selection, groupe, resumes]);
    if (signature === signatureListe) return;
    signatureListe = signature;
    const tete = el("div", "tete-liste");
    tete.append(el("h4", "", `Elements · ${resumes.length}`));
    if (resumes.length >= 2) tete.append(bouton("Select all", () => projet.toutSelectionner(), "lien", "Select every element (Ctrl/Cmd+A)"));
    blocListe.replaceChildren(tete);
    if (groupe.length) {                       // plusieurs éléments sélectionnés : suppression groupée (une seule annulation)
      const barre = el("div", "barre-selection");
      barre.append(el("span", "", `${groupe.length} elements selected`),
        ...(projet.etat().elements.some((x) => groupe.includes(x.id) && estFerme(x))
          ? [bouton("Fill", () => projet.remplirSelection(true), "btn sm", "Fill the closed shapes in the selection"),
            bouton("No fill", () => projet.remplirSelection(false), "btn sm")] : []),
        bouton("Delete", () => projet.supprimerSelection(), "btn sm", "Delete the selected elements (Delete key). Undo brings them back."),
        bouton("Deselect", () => projet.selectionner(null), "btn sm"));
      blocListe.append(barre);
    }
    if (!resumes.length) {
      blocListe.append(el("p", "hint", "Pick a tool on the left and draw on the table."));
      return;
    }
    const liste = el("div", "liste");
    liste.title = "Run order = list order. Drag the number to reorder.";
    for (const r of resumes) {
      const ligne = el("div", groupe.includes(r.id) ? "el on" : "el"); ligne.dataset.id = r.id;
      const num = el("span", "num", String(r.numero)); num.title = "Drag to reorder";
      const texte = el("div", "", r.titre); texte.append(el("small", "", r.detail));
      ligne.append(num, texte, el("span", "hint mono", `${decimale(r.duree_s, 1)} s`));
      ligne.addEventListener("click", (ev) => (ev.shiftKey ? projet.basculerSelection(r.id) : projet.selectionner(r.id)));
      glisser(num, ligne, r.id, liste);
      liste.append(ligne);
    }
    blocListe.append(liste);
  }

  function glisser(poignee, ligne, id, liste) {
    let actif = false;
    const cibleIndex = (y) => {
      const autres = [...liste.children].filter((c) => c !== ligne);
      return indexDepuisY(y, autres.map((c) => { const b = c.getBoundingClientRect(); return b.top + b.height / 2; }));
    };
    poignee.addEventListener("pointerdown", (e) => {
      e.preventDefault(); e.stopPropagation(); actif = true; ligne.classList.add("glisse");
      try { poignee.setPointerCapture(e.pointerId); } catch (_) { /* déjà relâché */ }
    });
    poignee.addEventListener("pointerup", (e) => {
      if (!actif) return;
      actif = false; ligne.classList.remove("glisse");
      const i = cibleIndex(e.clientY);
      if (i !== projet.etat().elements.findIndex((x) => x.id === id)) projet.reordonner(id, i);
    });
    poignee.addEventListener("pointercancel", () => { actif = false; ligne.classList.remove("glisse"); });
    poignee.addEventListener("click", (e) => e.stopPropagation());
  }

  // ---------------------------------------------------------------- recette (vue liste, repliée)
  function rendreRecette() {
    const r = () => projet.etat().recette;
    if (!recetteConstruite) {
      recetteConstruite = true;
      const entete = el("button", "repli"); entete.type = "button";
      const titre = el("span", "repli-titre", "Recipe"), resume = el("span", "repli-resume");
      entete.append(titre, resume);
      const corps = el("div", "repli-corps");
      entete.addEventListener("click", () => { recetteOuverte = !recetteOuverte; rendreRecette(); });
      const maj = (patch) => projet.modifierRecette(patch);
      const ajouter = (c) => { corps.append(c.noeud); actualisationsRecette.push(c.actualiser); };
      ajouter(champ("Material", { texte: true, lire: () => r().materiau, ecrire: (v) => maj({ materiau: v }) }));
      ajouter(champ("Flow", { unite: "V", lire: () => r().debit_v, ecrire: (v) => maj({ debit_v: v }) }));
      ajouter(champ("Dot duration", { unite: "s", pas: "0.1", lire: () => r().duree_point_s, ecrire: (v) => maj({ duree_point_s: v }) }));
      blocRecette.replaceChildren(entete, corps);
      corps.append(el("p", "hint", "Speed, heights and dispense lead time: Bench › Heights and speeds."));
      blocRecette.title = "Recipe values apply to every element without its own setting.";
    }
    const [entete, corps] = blocRecette.children;
    entete.setAttribute("aria-expanded", String(recetteOuverte));
    entete.querySelector(".repli-titre").textContent = "Recipe settings";
    entete.querySelector(".repli-resume").textContent = `${decimale(r().debit_v, 1)} V · ${decimale(r().duree_point_s, 1)} s ${recetteOuverte ? "▾" : "▸"}`;
    corps.hidden = !recetteOuverte;
    actualisationsRecette.forEach((f) => f());
  }

  // ---------------------------------------------------------------- épaisseur (vue liste, sous les éléments)
  // Seule l'épaisseur d'une pièce plate se règle ici ; hauteurs et vitesses : Banc › Heights and speeds, nulle part ailleurs.
  let epaisseur = null;
  function rendreHauteurs() {
    const r = () => projet.etat().recette;
    if (!epaisseur) {
      epaisseur = champ("Part thickness", { unite: "mm", lire: () => r().epaisseur_mm || 0, ecrire: (v) => projet.modifierRecette({ epaisseur_mm: v }) });
      epaisseur.noeud.querySelector("label").append(el("small", "sous-libelle", "sheet, box or shim under the drawing"));
      epaisseur.noeud.title = "Flat part on the table without a 3D file: its height above the table.";
      blocHauteurs.append(epaisseur.noeud);
    }
    blocHauteurs.hidden = !!projet.etat().piece;       // une pièce 3D donne sa propre hauteur
    epaisseur.actualiser();
  }

  // ---------------------------------------------------------------- vue élément
  function rendreElement(force) {
    const { elements, selection } = projet.etat();
    const e = elements.find((x) => x.id === selection);
    const pc = getPointChoisi();
    const pointIndex = e && pc && pc.id === e.id ? pc.index : -1;
    const formeCourbe = e && e.forme === "courbe" ? `${e.params.ferme}:${e.params.points_cles.length}:${estRectangle(e)}` : "";
    const cle = e ? [e.id, e.type, e.profil ? e.profil.type : "-", elements.indexOf(e), elements.length, formeCourbe,
      getPeinture(), pointIndex, getMisEnAvant() === e.id, ongletEl, !!projet.etat().piece, estFerme(e), !!e.remplissage].join("|") : "";
    if (!force && cle === cleElement) { actualisations.forEach((f) => f()); return; }
    cleElement = cle; actualisations = [];
    if (!e) { blocElement.replaceChildren(); return; }

    const courant = () => projet.etat().elements.find((x) => x.id === e.id) || e;
    const eff = () => reglagesEffectifs(courant(), projet.etat().recette);
    const maj = (patch) => projet.modifierElement(e.id, patch);
    const heritable = (k) => ({ herite: () => courant()[k] === null, revenir: () => maj({ [k]: null }) });
    const dans = (conteneur) => (c) => { conteneur.append(c.noeud); actualisations.push(c.actualiser); };

    // Onglets sans doublon : chaque réglage n'existe qu'à un endroit. Cordon : Shape (forme) · Flow · Height.
    // Point : Dot (durée, débit) · Height. Check with robot est dans Height (c'est là qu'on règle la hauteur).
    const onglets = e.type === "point" ? [["forme", "Dot"], ["hauteur", "Height"]]
      : [["forme", "Shape"], ["debit", "Flow"], ["hauteur", "Height"], ...(estFerme(e) ? [["remplir", "Fill"]] : [])];
    const onglet = getPeinture() ? "debit" : (onglets.some(([k]) => k === ongletEl) ? ongletEl : "forme");
    const barre = el("div", "onglets-el"); barre.setAttribute("role", "tablist");
    for (const [k, nom] of onglets) {
      const b = bouton(nom, () => { ongletEl = k; if (k !== "debit" && getPeinture()) onPeinture(false); rendreElement(true); }, k === onglet ? "onglet on" : "onglet");
      b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(k === onglet));
      barre.append(b);
    }
    blocElement.replaceChildren(barre);

    if (onglet === "forme") {
      const s = el("section", "section-el");
      if (e.type === "point") {                          // la vitesse d'un cordon est celle du Banc : pas de champ ici
        dans(s)(champ("Duration", { unite: "s", pas: "0.1", lire: () => eff().duree_s, ecrire: (v) => maj({ duree_s: v }), heritage: heritable("duree_s") }));
        dans(s)(champ("Flow", { unite: "V", lire: () => eff().debit_v, ecrire: (v) => maj({ debit_v: v }), heritage: heritable("debit_v") }));
        blocElement.append(s);
      }
      const sForme = rendreForme(e, courant, pointIndex, dans);
      if (sForme) blocElement.append(sForme);
    } else if (onglet === "remplir") {
      blocElement.append(rendreRemplissage(e, courant, dans));
    } else if (onglet === "debit") {
      const sFlow = el("section", "section-el");
      rendreFlow(e, sFlow, courant, eff, maj, dans(sFlow));
      blocElement.append(sFlow);
      if (estFerme(e)) blocElement.append(rendreRecouvrement(courant, maj, dans));
    } else {
      const s = el("section", "section-el");
      const surface = surfaceNommee(projet.etat());
      dans(s)(champ(`Dispense height above ${surface}`, { unite: "mm", lire: () => eff().hauteur_mm, ecrire: (v) => maj({ hauteur_mm: v }), heritage: heritable("hauteur_mm"), robotZ: true }));
      s.lastChild.title = `Gap between the tip and ${surface} while dispensing. Default: Bench › Heights and speeds.`;
      blocElement.append(s);
      if (e.type === "point") blocElement.append(rangee(bouton("Check with robot", () => onAssistant(e.id), "btn sm", "The robot comes above the dot: adjust the object, set the height.")));
      else blocElement.append(rendreHauteur(e, courant));
    }
    blocElement.append(rangee(bouton("Move up", () => projet.monter(e.id)), bouton("Move down", () => projet.descendre(e.id)),
      bouton("Delete", () => projet.supprimer(e.id), "btn sm danger", "Delete this element (Ctrl+Z to undo)")));
  }

  // Remplissage d'une forme fermée (zone de colle) : case, écartement, angle, contour d'abord ; message si impossible.
  function rendreRemplissage(e, courant, dans) {
    const s = el("section", "section-el");
    const r = () => courant().remplissage;
    const caseFill = el("label", "securite securite-barre"), cFill = el("input"); cFill.type = "checkbox"; cFill.checked = !!e.remplissage;
    caseFill.append(cFill, el("span", "", "Fill this shape"));
    caseFill.title = "Cover the inside with parallel lines (glue area). Closed shapes inside become holes, unless they are filled too.";
    cFill.addEventListener("change", () => projet.modifierRemplissage(e.id, cFill.checked ? {} : null));
    s.append(caseFill);
    if (e.remplissage) {
      const motif = el("div", "champ"); motif.append(el("label", "", "Pattern"), el("span", "mono", "Lines"));
      s.append(motif);
      dans(s)(champ("Spacing", { unite: "mm", lire: () => r().ecart_mm, ecrire: (v) => projet.modifierRemplissage(e.id, { ecart_mm: v }) }));
      s.lastChild.querySelector("label").append(el("small", "sous-libelle", "about one bead width: set it with a test"));
      dans(s)(champ("Angle", { unite: "°", pas: "5", lire: () => r().angle_deg, ecrire: (v) => projet.modifierRemplissage(e.id, { angle_deg: v }) }));
      const caseC = el("label", "securite securite-barre"), cC = el("input"); cC.type = "checkbox"; cC.checked = e.remplissage.contour;
      caseC.append(cC, el("span", "", "Trace the outline first"));
      cC.addEventListener("change", () => projet.modifierRemplissage(e.id, { contour: cC.checked }));
      s.append(caseC, el("p", "hint", "The fill uses the shape's base flow and height."));
      const erreur = el("div", "hint err");
      const majErreur = () => { const x = parcoursRemplissage(courant(), projet.etat().elements).erreur; erreur.textContent = x || ""; erreur.hidden = !x; };
      majErreur(); actualisations.push(majErreur);
      s.append(erreur);
    }
    return s;
  }

  // Recouvrement de jonction d'une forme fermée : longueur en mm (curseur et champ), la zone est surlignée sur le plateau.
  function rendreRecouvrement(courant, maj, dans) {
    const s = section("Seam overlap");
    const tour = () => Math.floor(longueurChemin(courant().chemin));
    const effectif = () => recouvrementEffectif(courant(), projet.etat().recette);
    const valeur = () => Math.round(effectif());
    const curseur = el("input", "curseur-recouvrement"); curseur.type = "range"; curseur.min = "0"; curseur.step = "1";
    curseur.setAttribute("aria-label", "Seam overlap length");
    let enGeste = false;                                    // tout un glisser = une seule étape d'annulation
    curseur.addEventListener("input", () => {
      if (!enGeste) { enGeste = true; projet.debutGeste(); }
      const v = Number(curseur.value);
      maj({ recouvrement_mm: v >= tour() ? longueurChemin(courant().chemin) : v });
    });
    curseur.addEventListener("change", () => { if (enGeste) { enGeste = false; projet.finGeste(); } });
    s.append(curseur);
    dans(s)(champ("Length", { unite: "mm", pas: "1", lire: valeur, ecrire: (v) => maj({ recouvrement_mm: v }),
      heritage: { herite: () => courant().recouvrement_mm === null || courant().recouvrement_mm === undefined, revenir: () => maj({ recouvrement_mm: null }) } }));
    const pastille = s.lastChild.querySelector(".heritage"); pastille.textContent = "auto";
    s.lastChild.querySelector(".lien").textContent = "Back to auto";
    const aide = el("p", "hint"); s.append(aide);
    const actualiser = () => {
      curseur.max = String(tour());
      if (document.activeElement !== curseur) curseur.value = String(valeur());
      const L = effectif();
      pastille.title = `${projet.etat().recette.jonction_mm ?? 30} mm (Bench › Seam ramp), or a quarter of the loop on small shapes`;
      aide.textContent = L <= 0 ? "Off: the flow starts and stops at full rate on the same spot."
        : `The flow ramps up over ${valeur()} mm and ramps down over the same ${valeur()} mm (highlighted on the table). Maximum ${tour()} mm: two full turns.`;
    };
    actualiser(); actualisations.push(actualiser);
    return s;
  }

  // Rampes de jonction à montrer sur le graphe : forme fermée dont le contour est dosé, recouvrement non nul.
  function rampeDe(element) {
    const { recette } = projet.etat();
    const mm = element.remplissage && !element.remplissage.contour ? 0 : recouvrementEffectif(element, recette);
    return mm > 0 ? { mm, courbure: recette.jonction_courbure } : null;
  }

  // Débit d'un cordon : graphe (nœuds retouchables), Paint (pinceau), profil et ses réglages.
  function rendreFlow(e, sFlow, courant, eff, maj, ajouter) {
    const profil = () => courant().profil;
    const type = e.profil ? e.profil.type : "constant";
    const zoneGraphe = el("div", "graphe-zone"); sFlow.append(zoneGraphe);
    const graphe = monterGraphe(zoneGraphe, {
      lire: () => ({ profil: profil(), longueurMm: longueurChemin(courant().chemin), debitHerite: eff().debit_v, rampe: rampeDe(courant()) }),
      ecrire: (nouveau) => maj({ profil: nouveau }),
      onChoix: onNoeud,
    });
    actualisations.push(graphe.rendre);

    // Paint + profil sur une rangée
    const peinture = getPeinture();
    const bPaint = bouton(peinture ? "Painting…" : "Paint", () => onPeinture(!peinture), peinture ? "btn sm on" : "btn sm",
      "Paint the flow along this bead on the table (key B). Ctrl+Z undoes a stroke.");
    bPaint.setAttribute("aria-pressed", String(peinture)); bPaint.setAttribute("aria-label", "Paint");
    const choix = el("select", "val profil-choix"); choix.setAttribute("aria-label", "Flow profile");
    for (const p of ["constant", "rampe", "sinus", "perso", ...(type === "peinture" ? ["peinture"] : [])]) {
      const o = el("option", "", NOMS_PROFILS[p]); o.value = p; o.selected = p === type; o.disabled = p === "peinture"; choix.append(o);
    }
    choix.title = "Flow profile. Custom: tap the graph to add a node, drag to move it.";
    choix.addEventListener("change", () => {
      const p = choix.value, L = longueurChemin(courant().chemin);
      maj({ profil: p === "perso" ? profilPersoDepuis(profil(), L, eff().debit_v) : profilParDefaut(p, eff().debit_v) });
    });
    sFlow.append(rangee(bPaint, choix));

    if (peinture) sFlow.append(palettePinceau());
    const majProfil = (k, v) => maj({ profil: { ...(profil() || { type: "constant" }), [k]: v } });
    if (type === "constant") {
      ajouter(champ("Flow", { unite: "V", lire: () => (profil() ? profil().debit_v : eff().debit_v), ecrire: (v) => maj({ profil: { type: "constant", debit_v: v } }),
        heritage: { herite: () => !profil(), revenir: () => maj({ profil: null }) } }));
    } else if (type === "rampe") {
      ajouter(champ("Start", { unite: "V", lire: () => profil().debut_v, ecrire: (v) => majProfil("debut_v", v) }));
      ajouter(champ("End", { unite: "V", lire: () => profil().fin_v, ecrire: (v) => majProfil("fin_v", v) }));
    } else if (type === "sinus") {
      ajouter(champ("Minimum", { unite: "V", lire: () => profil().min_v, ecrire: (v) => majProfil("min_v", v) }));
      ajouter(champ("Maximum", { unite: "V", lire: () => profil().max_v, ecrire: (v) => majProfil("max_v", v) }));
      ajouter(champ("Period", { unite: "mm", pas: "1", lire: () => profil().periode_mm, ecrire: (v) => majProfil("periode_mm", v) }));
    }
  }

  // Réglages du pinceau, alignés en grille (visibles seulement pendant « Paint »).
  function palettePinceau() {
    const palette = el("div", "palette-pinceau");
    palette.title = "Size = length of the transition; Hardness = sharpness of its edge; Strength = how far the flow moves toward the chosen value.";
    for (const [nom, unite, pas, k, afficher, lire] of REGLAGES_PINCEAU) {
      const c = champ(nom, { unite, pas, lire: () => decimale(afficher(pinceau[k]), k === "v" ? 1 : 0).replace(/\.0$/, ""),
        ecrire: (v) => { Object.assign(pinceau, borneesPinceau({ ...pinceau, [k]: lire(v) })); actualisations.forEach((f) => f()); } });
      palette.append(c.noeud); actualisations.push(c.actualiser);
    }
    const gomme = el("label", "securite"), caseGomme = el("input"); caseGomme.type = "checkbox"; caseGomme.checked = !!pinceau.gomme;
    gomme.append(caseGomme, el("span", "", "Eraser"));
    gomme.title = "Paints the base flow back";
    caseGomme.addEventListener("change", () => { pinceau.gomme = caseGomme.checked; });
    palette.append(gomme);
    return palette;
  }

  // Hauteur : résumé, mini-profil de Z, « Check with robot » (mis en avant juste après le dessin), « Clear heights ».
  function rendreHauteur(e, courant) {
    const s = el("section", "section-el");                  // dans l'onglet Height : pas de second titre
    const resume = el("div", "resume-z"), svg = noeudSvg("svg", { viewBox: "0 0 240 70", class: "graphe-z", role: "img", "aria-label": "Height along the path" });
    const enAvant = getMisEnAvant() === e.id;
    const bCheck = bouton("Check with robot", () => onAssistant(e.id), enAvant ? "btn pri" : "btn sm",
      "The robot comes above each point: adjust the object, lower the tip, save the height.");
    const bClear = bouton("Clear heights", () => projet.effacerHauteurs(e.id), "btn sm", "Forget the heights saved with the robot: the whole bead uses the dispense height above");
    const alerte = el("div", "alerte warn"); alerte.hidden = true;
    if (enAvant) s.append(el("p", "hint en-avant", "Check placement and height with the robot."));
    s.append(resume, svg, alerte, rangee(bCheck, bClear));
    const actualiser = () => {
      const el_ = courant(), arrets = arretsAssistant(el_), faits = arrets.filter((a) => a.z !== null);
      const zDefaut = reglagesEffectifs(el_, projet.etat().recette).hauteur_mm;
      if (!faits.length) resume.textContent = `${decimale(zDefaut, 1)} mm above ${surfaceNommee(projet.etat())} everywhere`;
      else {
        const zs = faits.map((a) => a.z), mini = Math.min(...zs), maxi = Math.max(...zs);
        resume.textContent = `${decimale(mini, 1)}${maxi > mini ? `–${decimale(maxi, 1)}` : ""} mm above ${surfaceNommee(projet.etat())} · ${faits.length} / ${arrets.length} points set`;
      }
      bClear.hidden = !faits.length;
      const texteAlerte = alerteHauteur(faits.map((a) => [a.f, a.z]), projet.etat().recette.hauteur_deplacement_mm);
      alerte.hidden = !texteAlerte; alerte.textContent = texteAlerte || "";
      const montrer = el_.type === "cordon" && faits.length > 0;
      svg.toggleAttribute("hidden", !montrer);                     // un SVG n'a pas de propriété `hidden` : l'attribut seulement
      if (montrer) dessinerProfilZ(svg, courbeZ(el_, projet.etat().recette), faits);
    };
    actualiser(); actualisations.push(actualiser);
    return s;
  }

  // Forme : rayon commun (rectangle), amplitude / périodes (sinusoïde), ouverte / fermée et point touché (courbe).
  function rendreForme(e, courant, pointIndex, dans) {
    if (e.type !== "cordon") return null;
    if (estRectangle(e)) {
      const s = section("Shape");
      dans(s)(champ("Corner radius", { unite: "mm", pas: "0.5", lire: () => courant().params.points_cles[0].rayon_mm,
        ecrire: (v) => projet.reglerPointCle(e.id, 0, { rayon_mm: v }) }));
      s.lastChild.title = "Same radius for the 4 corners (you can also drag a corner's arrow on the table)";
      return s;
    }
    if (e.forme === "sinusoide") {
      const s = section("Shape"), regler = (patch) => projet.reglerSinusoide(e.id, patch);
      dans(s)(champ("Amplitude", { unite: "mm", pas: "1", lire: () => Math.round(courant().params.amplitude * 10) / 10, ecrire: (v) => regler({ amplitude: v }) }));
      dans(s)(champ("Periods", { pas: "1", lire: () => courant().params.periodes, ecrire: (v) => regler({ periodes: v }) }));
      return s;
    }
    if (e.forme === "cercle" || e.forme === "spirale") {
      if (!e.params || !Array.isArray(e.params.centre)) return null;          // ancien dessin sans centre : rien à régler
      const s = section("Shape"), regler = (patch) => projet.reglerForme(e.id, patch, getPlateau());
      dans(s)(champ("Radius", { unite: "mm", pas: "1", lire: () => Math.round(courant().params.rayon * 10) / 10, ecrire: (v) => regler({ rayon: v }) }));
      s.lastChild.title = "You can also drag the round handle on the table";
      if (e.forme === "spirale") dans(s)(champ("Turns", { pas: "0.5", lire: () => courant().params.tours, ecrire: (v) => regler({ tours: v }) }));
      return s;
    }
    if (e.forme !== "courbe") return null;
    const s = section("Shape");
    const ferme = e.params.ferme, nb = e.params.points_cles.length;
    const seg = el("div", "seg");
    for (const [nom, valeur] of [["Open", false], ["Closed", true]]) {
      const b = el("button", ferme === valeur ? "on" : "", nom); b.type = "button";
      b.setAttribute("aria-pressed", String(ferme === valeur));
      b.disabled = valeur && nb < 3 && !ferme;
      b.addEventListener("click", () => { if (courant().params.ferme !== valeur) projet.fermerCourbe(e.id, valeur); });
      seg.append(b);
    }
    s.append(seg);
    if (pointIndex < 0 || pointIndex >= nb) {
      s.append(el("p", "hint", "Tap a point on the table to edit it."));
      return s;
    }
    s.append(el("div", "point-titre", `Point ${pointIndex + 1} / ${nb}`));
    dans(s)(champ("Radius", { unite: "mm", pas: "0.5", lire: () => (courant().params.points_cles[pointIndex] || {}).rayon_mm ?? 0,
      ecrire: (v) => projet.reglerPointCle(e.id, pointIndex, { rayon_mm: v }) }));
    s.lastChild.title = "0 = sharp corner. The radius is limited by the length of the neighbouring segments.";
    const apres = bouton("Add point after", () => { projet.insererPointCle(e.id, pointIndex); onPointChoisi(pointIndex + 1); });
    apres.disabled = !ferme && pointIndex === nb - 1;
    const suppr = bouton("Delete point", () => { projet.supprimerPointCle(e.id, pointIndex); onPointChoisi(null); });
    suppr.disabled = nb <= 2;
    s.append(rangee(apres, suppr));
    return s;
  }

  // ---------------------------------------------------------------- pièce posée
  // Vue liste : une ligne comme un élément (nom, hauteur max) et les refus éventuels ; on la touche pour ouvrir sa vue
  // détail (état de la position, Move / rotate, Check position with robot, Remove part), comme un élément.
  let objetOuvert = null;                            // vue détail ouverte : "piece", "image" ou null
  const blocPiece = el("div", "bloc"); blocPiece.hidden = true;
  const lignePiece = el("div", "el el-piece"), textePiece = el("div", ""), refusPiece = el("div", "alerte err");
  lignePiece.append(el("span", "num", "3D"), textePiece);
  lignePiece.title = "Open the part: position, check with the robot, remove";
  lignePiece.addEventListener("click", () => { objetOuvert = "piece"; projet.selectionner(null); rendre(); });
  blocPiece.append(el("h4", "", "Part"), lignePiece, refusPiece);
  blocListe.before(blocPiece);

  const champsPiece = [];
  for (const [nom, unite, pas, lire, ecrire] of [
    ["U", "mm", "0.5", (p) => p.pose.u, (v) => projet.reglerPose({ u: v }, getPlateau())],
    ["V", "mm", "0.5", (p) => p.pose.v, (v) => projet.reglerPose({ v }, getPlateau())],
    ["Angle", "°", "1", (p) => p.pose.angle_deg, (v) => projet.reglerPose({ angle_deg: v }, getPlateau())],
  ]) champsPiece.push(champ(nom, { unite, pas, ecrire, lire: () => { const p = projet.etat().piece; return p ? Math.round(lire(p) * 10) / 10 : ""; } }));

  // Vue détail de la pièce : verrouillée une fois posée (on dessine dessus sans l'attraper) ; « Move / rotate » la déverrouille.
  const blocPieceDetail = el("div", "bloc"); blocPieceDetail.hidden = true;
  const etatPiece = el("p", "etat-objet"), bPlacer = bouton("Move / rotate", () => onEditionPiece(true), "btn sm", "Unlock the part: drag it, turn it with the round handle");
  const bVerifPiece = bouton("Check position with robot", () => onVerifierPosition("piece"), "btn sm",
    "The robot goes to two corners of the part, tip just above it: slide then turn the real part to match");
  blocPieceDetail.append(etatPiece, rangee(bPlacer, bVerifPiece),
    rangee(bouton("Remove part", () => { objetOuvert = null; projet.retirerPiece(); }, "btn sm danger", "Take the part off the drawing (Ctrl+Z to undo)")));
  blocPieceDetail.title = "Heights follow the part surface.";
  blocElement.before(blocPieceDetail);

  function rendrePiece(visible) {
    const p = projet.etat().piece;
    blocPiece.hidden = !visible || !p;
    if (blocPiece.hidden) return;
    textePiece.replaceChildren(p.nom, el("small", "", `${decimale(p.hauteur_max, 1)} mm high`));
    const refus = getRefus(), texte = getErreurPiece() || refus.slice(0, 4).map((r) => `Element ${r.element}: ${r.raison}`).join(" · ");
    refusPiece.hidden = !texte; refusPiece.textContent = texte;
  }
  function rendrePieceDetail(visible) {
    const p = projet.etat().piece;
    blocPieceDetail.hidden = !visible || !p;
    if (blocPieceDetail.hidden) return;
    etatPiece.textContent = p.verifiee ? "Position checked with the robot" : "Position not checked yet";
    etatPiece.className = "etat-objet " + (p.verifiee ? "ok" : "warn");
    bVerifPiece.className = p.verifiee ? "btn sm" : "btn sm pri";
  }

  // Image de fond : comme la pièce, une ligne (nom, taille) dans la liste, et une vue détail quand on la touche. Posée pour
  // dessiner par-dessus, verrouillée ; les contours ne se font qu'à la demande.
  const ligneImage = el("div", "el el-image"), texteImage = el("div", "");
  ligneImage.append(el("span", "num", "IMG"), texteImage);
  ligneImage.title = "Open the image: position, check with the robot, outlines, remove";
  ligneImage.addEventListener("click", () => { objetOuvert = "image"; projet.selectionner(null); rendre(); });
  blocImage.append(el("h4", "", "Image"), ligneImage);

  const blocImageDetail = el("div", "bloc"); blocImageDetail.hidden = true;
  const etatImage = el("p", "etat-objet");
  const bVerifImage = bouton("Check position with robot", () => onVerifierPosition("image"), "btn sm",
    "The robot goes to two corners of the image, tip just above the surface: slide then turn the real sheet to match");
  blocImageDetail.append(etatImage,
    rangee(bouton("Move / resize", () => onImage("placer"), "btn sm", "Unlock the image: drag it, pull a corner"), bVerifImage),
    rangee(bouton("Outlines from the image…", () => onImage("contours"), "btn sm", "Make beads from the shapes of the image (optional)"),
      bouton("Remove image", () => { objetOuvert = null; onImage("retirer"); }, "btn sm danger")));
  blocElement.before(blocImageDetail);

  function rendreImage(visible) {
    const i = getImageFond();
    blocImage.hidden = !visible || !i;
    if (blocImage.hidden) return;
    texteImage.replaceChildren(i.nom, el("small", "", `${decimale(i.largeur_mm, 0)} × ${decimale(i.hauteur_mm, 0)} mm`));
  }
  function rendreImageDetail(visible) {
    const i = getImageFond();
    blocImageDetail.hidden = !visible || !i;
    if (blocImageDetail.hidden) return;
    etatImage.textContent = i.verifiee ? "Position checked with the robot" : "Position not checked yet";
    etatImage.className = "etat-objet " + (i.verifiee ? "ok" : "warn");
    bVerifImage.className = i.verifiee ? "btn sm" : "btn sm pri";
  }

  // Vue « placement » (pièce ou image déverrouillée) : rien d'autre à l'écran, le dessin est en pause.
  function rendrePlacement(pl) {
    blocPlacement.hidden = !pl;
    if (!pl) return;
    const exact = pl.exact ? (() => { const d = el("details", "reglages-fins"); d.append(el("summary", "", "Exact position"), ...champsPiece.map((c) => c.noeud)); champsPiece.forEach((c) => c.actualiser()); return d; })() : null;
    blocPlacement.replaceChildren(el("p", "grand", pl.aide), el("p", "hint", "Drawing is paused while you place it."),
      ...(exact ? [exact] : []), bouton("Done: lock it", () => pl.fini(), "btn pri plein"));
  }

  // En-tête : « ‹ Back » (vers la liste) à gauche du titre quand il y a un retour possible, le titre seul sinon.
  function majAriane(retour, titre) {
    cheminAriane.replaceChildren();
    cheminAriane.hidden = !retour;
    if (retour) cheminAriane.append(bouton("‹ Back", retour, "btn sm retour", "Back to the list of elements"));
    titreAriane.textContent = titre;
  }

  function rendre() {
    const pl = getPlacement();
    const { selection, elements } = projet.etat();
    const vueElement = !pl && !!selection && elements.some((x) => x.id === selection);
    // un élément touché, ou l'objet ouvert retiré : retour à la vue normale
    if (vueElement || (objetOuvert === "piece" && !projet.etat().piece) || (objetOuvert === "image" && !getImageFond())) objetOuvert = null;
    const vuePiece = !pl && !vueElement && objetOuvert === "piece", vueImage = !pl && !vueElement && objetOuvert === "image";
    const vueListe = !pl && !vueElement && !vuePiece && !vueImage;
    blocListe.hidden = blocRecette.hidden = !vueListe; if (!vueListe) blocHauteurs.hidden = true;
    blocElement.hidden = !vueElement;
    rendrePiece(vueListe); rendrePieceDetail(vuePiece); rendreImage(vueListe); rendreImageDetail(vueImage); rendrePlacement(pl);
    blocAriane.hidden = vueListe;                   // la liste n'a pas de titre : elle est l'écran de départ
    if (pl) majAriane(null, pl.titre);
    else if (vuePiece) majAriane(() => { objetOuvert = null; rendre(); }, `Part · ${projet.etat().piece.nom}`);
    else if (vueImage) majAriane(() => { objetOuvert = null; rendre(); }, `Image · ${getImageFond().nom}`);
    else if (vueElement) {
      const e = elements.find((x) => x.id === selection);
      majAriane(() => projet.selectionner(null), `${elements.indexOf(e) + 1} · ${nomElement(e)}`);
      rendreElement(false);
    } else { cleElement = null; blocElement.replaceChildren(); rendreListe(); rendreHauteurs(); rendreRecette(); }
  }
  rendre();
  return { rendre };
}
