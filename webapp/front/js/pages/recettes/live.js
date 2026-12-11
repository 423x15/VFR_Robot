// Vue Live : la dernière recette modifiée, en grand, relue chaque seconde pendant que Claude la construit (serveur MCP).
// Lecture seule : rien ne s'enregistre ni ne se lance ici ; « Open in Workshop » passe par la page Recettes.
import { el } from "../../dom.js";
import { hashPour } from "../../router.js";
import { plateauDepuisConfig } from "../atelier/plateau.js";
import { resumeElement, dureeTotale } from "../atelier/modele.js";
import { elementChange, dessinSvg, courbeSvg, age, sonder, aIgnorer, dejaLa, GUIDE, texteInstallation } from "./live-modele.js";
import { meta } from "./modele.js";
import { monterLive3d } from "./live-3d.js";

const DELAI_MS = 1000;

// Texte à copier dans Claude, avec son bouton. Sans presse-papiers (iPad en http), le texte est sélectionné à la place.
function creerTexteACopier(appeler) {
  const bloc = el("div", "a-copier");
  const texte = el("pre", "", "Loading…");
  const copier = el("button", "btn sm pri", "Copy text"); copier.type = "button"; copier.disabled = true;
  copier.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(texte.textContent); copier.textContent = "Copied"; }
    catch { getSelection().selectAllChildren(texte); copier.textContent = "Text selected: copy it"; }
  });
  appeler("/api/recettes/installation-claude")
    .then((infos) => { texte.textContent = texteInstallation(infos); copier.disabled = false; })
    .catch(() => { texte.textContent = "The installation text could not be loaded. Reload the page."; });
  bloc.append(texte, copier);
  return bloc;
}

function creerGuide(appeler) {
  const bloc = el("div", "guide"), carte = el("div", "guide-carte");
  const etapes = el("ol", "");
  etapes.append(...GUIDE.etapes.map((texte) => el("li", "", texte)));
  const autre = el("details", "alternative"), resume = el("summary", "", GUIDE.alternative.split(":")[0]);
  autre.append(resume, el("p", "hint", GUIDE.alternative), creerTexteACopier(appeler));
  etapes.firstElementChild.append(autre);
  etapes.lastElementChild.append(el("blockquote", "", GUIDE.exemple));
  carte.append(el("h3", "", GUIDE.titre), el("p", "", GUIDE.intro), etapes, el("p", "hint", GUIDE.note));
  bloc.append(carte);
  return bloc;
}

// Rien en cours de construction : la page attend, la dernière recette reste à un clic.
function creerAttente(montrerDerniere) {
  const bloc = el("div", "guide attente"), carte = el("div", "guide-carte");
  const derniere = el("button", "btn sm", "Show the last recipe"); derniere.type = "button";
  derniere.addEventListener("click", montrerDerniere);
  carte.append(el("h3", "", "Waiting for Claude"), el("p", "", "Ask Claude for a recipe: it appears here as it is being built."),
    el("blockquote", "", GUIDE.exemple), derniere);
  bloc.append(carte);
  return bloc;
}

export function monterLive(racine, { appeler, getConfig, info, boutonOuvrir }) {
  let recette = null, empreinte = "", idNouveau = null, aideDemandee = false;
  let ignoree, lueEnDernier = null;               // `ignoree` : recette déjà là à l'ouverture (undefined = pas encore lu)
  racine.classList.add("mode-live");

  const barre = el("div", "rbar");
  const retour = el("a", "btn sm", "← Recipes"); retour.href = hashPour("recettes");
  const titre = el("h2", "titre-live");
  const badge = el("span", "badge b-idle", "Connecting…"); badge.setAttribute("role", "status");
  const bAide = el("button", "btn sm", "How to connect Claude"); bAide.type = "button";
  barre.append(retour, titre, badge, el("div", "espace"), info, bAide);

  const corps = el("div", "live");
  const dessin = el("div", "dessin");
  const cote = el("div", "cote");
  const description = el("p", "hint");
  const liste = el("ol", "elements");
  const blocCourbe = el("div", "bloc-courbe"), courbe = el("div", "courbe");
  blocCourbe.append(el("div", "hint", "Flow of the highlighted bead (0–10 V)"), courbe);
  const total = el("div", "hint");
  // Un bouton neuf par recette affichée : une confirmation en attente ne doit pas ouvrir la recette arrivée entre-temps.
  const creerBoutonOuvrir = (id) => {
    const b = el("button", "btn pri", "Open in Workshop"); b.type = "button";
    boutonOuvrir(b, () => id);
    return b;
  };
  let ouvrir = creerBoutonOuvrir(null);
  cote.append(description, liste, blocCourbe, total, ouvrir);
  const guide = creerGuide(appeler);
  const attente = creerAttente(() => { ignoree = null; rendre(lueEnDernier); });
  corps.append(dessin, guide, attente, cote);
  racine.replaceChildren(barre, corps);

  // Sans aucune recette, le guide prend toute la page ; en attente ou avec une recette, le bouton l'affiche à la place.
  function disposer() {
    const enAttente = !recette && !!lueEnDernier;
    const montrerGuide = aideDemandee || (!recette && !enAttente);
    guide.hidden = !montrerGuide;
    attente.hidden = montrerGuide || !enAttente;
    dessin.hidden = !recette || montrerGuide;
    cote.hidden = !recette;
    corps.classList.toggle("sans-recette", !recette);
    bAide.hidden = !recette && !enAttente;
    bAide.textContent = aideDemandee ? (recette ? "Back to the recipe" : "Back") : "How to connect Claude";
    bAide.setAttribute("aria-pressed", String(aideDemandee));
  }
  bAide.addEventListener("click", () => { aideDemandee = !aideDemandee; disposer(); });
  disposer();

  function ligne(e) {
    let texte;
    try { texte = resumeElement(e, recette.reglages || {}, recette.elements); }
    catch { texte = "Unreadable element"; }
    return el("li", e.id === idNouveau ? "nouveau" : "", texte);
  }

  // Recette avec une pièce : vue 3D (la pièce se construit) ; sinon, ou si la 3D n'est pas possible, le plateau à plat.
  const plan = el("div", "plan"), volume = el("div", "volume");
  dessin.append(plan, volume);
  let sans3d = null;                                              // pièce dont la 3D a échoué (pas de WebGL, fichier disparu)
  const vue3d = monterLive3d(volume, { appeler, getPlateau: () => plateauDepuisConfig(getConfig()),
    onEchec: () => { sans3d = recette?.piece?.id ?? null; if (recette) dessiner(); } });
  function dessinerScene() {
    const en3d = !!(recette.piece?.pose && recette.piece.id !== sans3d);
    plan.hidden = en3d; volume.hidden = !en3d;
    if (en3d) { vue3d.montrer(recette, idNouveau); return; }
    vue3d.fermer();
    plan.innerHTML = dessinSvg(recette, plateauDepuisConfig(getConfig()), idNouveau);
  }

  function dessiner() {
    dessinerScene();
    const elements = recette.elements.filter(Boolean);
    titre.textContent = recette.nom;
    description.textContent = recette.description || "";
    liste.replaceChildren(...elements.map(ligne));
    if (!elements.length) liste.replaceChildren(el("li", "hint", "Empty recipe: waiting for the first shape."));
    const svg = courbeSvg(elements.find((e) => e.id === idNouveau));
    blocCourbe.hidden = !svg;
    courbe.innerHTML = svg || "";
    let duree = 0;
    try { duree = dureeTotale(elements, recette.reglages || {}) || 0; } catch { /* élément abîmé : pas de durée */ }
    total.textContent = meta({ nb_elements: elements.length, duree_s: duree });
    liste.querySelector("li.nouveau")?.scrollIntoView({ block: "nearest" });
  }

  function rendre(lue, erreur) {
    if (erreur) { badge.textContent = "Connection lost, retrying…"; badge.className = "badge b-warn"; return; }
    lueEnDernier = lue;
    if (ignoree === undefined) ignoree = aIgnorer(lue, Date.now());
    if (!lue || dejaLa(lue, ignoree)) {
      if (recette || !lue) aideDemandee = false;
      recette = null; empreinte = ""; vue3d.fermer();
      badge.textContent = "Waiting for a recipe"; badge.className = "badge b-idle";
      titre.textContent = "";
      disposer();
      return;
    }
    if (!recette) aideDemandee = false;             // la recette arrive : elle passe devant le guide
    const nouvelleEmpreinte = `${lue.id}|${lue.version}|${lue.modifie}|${getConfig() ? 1 : 0}`;
    if (nouvelleEmpreinte !== empreinte) {
      if (lue.id !== recette?.id) { const neuf = creerBoutonOuvrir(lue.id); ouvrir.replaceWith(neuf); ouvrir = neuf; }
      idNouveau = elementChange(recette, lue) ?? (lue.elements.some((e) => e?.id === idNouveau) ? idNouveau : null);
      recette = lue; empreinte = nouvelleEmpreinte;
      disposer();
      dessiner();
    }
    const a = age(recette.modifie, Date.now());
    badge.textContent = a.direct ? `Live · ${a.texte}` : a.texte ? `Idle · ${a.texte}` : "Idle";
    badge.className = `badge ${a.direct ? "b-ok" : "b-idle"}`;
  }

  const arreter = sonder(() => appeler("/api/recettes/derniere", { delaiMs: 5000 }), rendre, DELAI_MS);
  return () => { arreter(); vue3d.demonter(); racine.classList.remove("mode-live"); };
}
