// Vue Live : la dernière recette modifiée, en grand, relue chaque seconde pendant que Claude la construit (serveur MCP).
// Lecture seule : rien ne s'enregistre ni ne se lance ici ; « Open in Workshop » passe par la page Recettes.
import { el } from "../../dom.js";
import { hashPour } from "../../router.js";
import { plateauDepuisConfig } from "../atelier/plateau.js";
import { resumeElement, dureeTotale } from "../atelier/modele.js";
import { elementChange, dessinSvg, courbeSvg, age, sonder } from "./live-modele.js";
import { meta } from "./modele.js";

const DELAI_MS = 1000;

export function monterLive(racine, { appeler, getConfig, info, boutonOuvrir }) {
  let recette = null, empreinte = "", idNouveau = null;
  racine.classList.add("mode-live");

  const barre = el("div", "rbar");
  const retour = el("a", "btn sm", "← Recipes"); retour.href = hashPour("recettes");
  const titre = el("h2", "titre-live");
  const badge = el("span", "badge b-idle", "Connecting…"); badge.setAttribute("role", "status");
  barre.append(retour, titre, badge, el("div", "espace"), info);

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
  corps.append(dessin, cote);
  racine.replaceChildren(barre, corps);

  function ligne(e) {
    let texte;
    try { texte = resumeElement(e, recette.reglages || {}, recette.elements); }
    catch { texte = "Unreadable element"; }
    return el("li", e.id === idNouveau ? "nouveau" : "", texte);
  }

  function dessiner() {
    const config = getConfig();
    dessin.innerHTML = dessinSvg(recette, plateauDepuisConfig(config), idNouveau);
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
    if (!lue) {
      recette = null; empreinte = "";
      badge.textContent = "Waiting"; badge.className = "badge b-idle";
      titre.textContent = ""; cote.hidden = true;
      dessin.replaceChildren(el("p", "hint", "No recipe yet. Ask Claude to create one: it will appear here."));
      return;
    }
    const nouvelleEmpreinte = `${lue.id}|${lue.version}|${lue.modifie}|${getConfig() ? 1 : 0}`;
    if (nouvelleEmpreinte !== empreinte) {
      if (lue.id !== recette?.id) { const neuf = creerBoutonOuvrir(lue.id); ouvrir.replaceWith(neuf); ouvrir = neuf; }
      idNouveau = elementChange(recette, lue) ?? (lue.elements.some((e) => e?.id === idNouveau) ? idNouveau : null);
      recette = lue; empreinte = nouvelleEmpreinte; cote.hidden = false;
      dessiner();
    }
    const a = age(recette.modifie, Date.now());
    badge.textContent = a.direct ? `Live · ${a.texte}` : a.texte ? `Idle · ${a.texte}` : "Idle";
    badge.className = `badge ${a.direct ? "b-ok" : "b-idle"}`;
  }

  const arreter = sonder(() => appeler("/api/recettes/derniere", { delaiMs: 5000 }), rendre, DELAI_MS);
  return () => { arreter(); racine.classList.remove("mode-live"); };
}
