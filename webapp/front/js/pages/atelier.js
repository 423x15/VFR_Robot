// Écran Atelier : dessin d'éléments (points, cordons) sur le plateau. Rien ne part au robot dans cette version.
// La logique est dans pages/atelier/*.js (modules purs testés) ; ce fichier assemble le DOM.
import { el } from "../dom.js";
import { decimale } from "../format.js";
import { monterCanvas } from "./atelier/canvas.js";
import { projetCourant, projetExiste } from "./atelier/projet.js";
import { recetteInitiale } from "./atelier/modele.js";
import { plateauDepuisConfig, positionVersPlateau, vueInitiale } from "./atelier/plateau.js";

export function monter(conteneur, { store, appeler }) {
  let config = null, plateau = plateauDepuisConfig(null), vue = vueInitiale(), demonte = false;
  const nouveau = !projetExiste();       // une recette déjà modifiée n'est pas écrasée au retour sur la page
  const projet = projetCourant(recetteInitiale(null));
  const nettoyages = [];

  const racine = el("div", "atelier");
  const outils = el("aside", "outils");
  const zone = el("div", "zone"), cadre = el("div", "cadre"), plateauEl = el("div", "plateau");
  cadre.append(plateauEl); zone.append(cadre);
  const infos = el("div", "info"), puceTaille = el("span", "chip"), puceCurseur = el("span", "chip", "Curseur —");
  infos.append(puceTaille, puceCurseur); zone.append(infos);
  const panneau = el("aside", "panneau");
  const barre = el("div", "barre-action");
  racine.append(outils, zone, panneau, barre);
  conteneur.replaceChildren(racine);

  const position = () => {
    const e = store.courant();
    return positionVersPlateau(config && config.calibration, e && e.robot && e.robot.position);
  };
  const canvas = monterCanvas(plateauEl, {
    getPlateau: () => plateau, getProjet: () => projet, getVue: () => vue,
    getBrouillon: () => null, getPosition: position,
  });

  function afficherTaille() {
    const dims = `${decimale(plateau.largeur, 0)} × ${decimale(plateau.profondeur, 0)} mm`;
    puceTaille.textContent = plateau.calibre ? `Plateau ${dims}` : `Course ${dims} · non calibré`;
  }
  const rendre = () => { afficherTaille(); canvas.rendre(); };

  nettoyages.push(projet.abonner(rendre), store.abonner(rendre));
  window.addEventListener("resize", rendre); nettoyages.push(() => window.removeEventListener("resize", rendre));
  rendre();

  appeler("/api/config").then((cfg) => {
    if (demonte) return;
    config = cfg; plateau = plateauDepuisConfig(cfg);
    if (nouveau) projet.modifierRecette(recetteInitiale(cfg));
    rendre();
  }).catch(() => { /* configuration illisible : course par défaut, puce « non calibré » */ });

  if (location.search.includes("debug")) window.__atelier = { projet, plateau: () => plateau };

  return () => { demonte = true; nettoyages.forEach((f) => f()); conteneur.replaceChildren(); };
}
