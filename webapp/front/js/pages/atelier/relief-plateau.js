// Relief de la pièce sur le plateau : teinte par hauteur, replacement des cases, aperçu (hauteurs et refus) tenu à jour.
// Les hauteurs et les refus viennent du serveur ; ici seulement l'affichage.
import { appliquerPose } from "./piece.js";
import { construireRequete } from "./execution.js";

const BAS = [214, 222, 232], HAUT = [58, 82, 120];
export function couleurHauteur(h, max) {
  const t = max > 0 ? Math.min(1, Math.max(0, h / max)) : 0;
  return BAS.map((b, i) => Math.round(b + (HAUT[i] - b) * t));
}
export const celluleVersPlateau = (g, i, j, pose) => appliquerPose([[g.u0 + (i + 0.5) * g.pas, g.v0 + (j + 0.5) * g.pas]], pose)[0];
// Hauteur proposée au-dessus du point haut d'après le dernier réglage de l'aiguille ; null si aucun réglage utilisable.
export function z0DepuisDefaut(z_plateau_aiguille, hauteur_max) {
  if (!Number.isFinite(z_plateau_aiguille)) return null;
  const z = Math.round((z_plateau_aiguille - hauteur_max) * 100) / 100;
  return z >= 0 ? z : null;
}
// Les déplacements passent à z - marge : une pointe encore tout en haut (jamais descendue) ne peut pas être enregistrée.
export const refusEnregistrement = (z, marge) => (z < marge ? `Lower the tip first: the height must be at least the safety margin (${marge} mm).` : null);
// Le dernier réglage d'aiguille n'est qu'une indication : le robot s'arrête une marge AU-DESSUS, l'opérateur finit à la main.
export const approcheDefaut = (z, marge) => (Number.isFinite(z) ? Math.max(0, Math.round((z - marge) * 100) / 100) : null);
export const cheminsDuProjet = (elements) => elements.map((e) => (e.type === "point" ? [[e.x, e.y]] : e.chemin));

// Corps envoyé à `apercu` : les chemins affichés, et les éléments tels qu'ils seront exécutés (trajet à animer).
// La pointe y est placée à la hauteur de dépôt au-dessus de la surface, les déplacements à la hauteur de déplacement.
export function elementsApercu(etatProjet) {
  return construireRequete(etatProjet, { sansDosage: true }).elements.map((e) => (e.type === "point"
    ? { type: "point", x: e.x, y: e.y, duree_s: e.duree_s, hauteur_mm: e.hauteur_mm }
    : { type: "cordon", points: e.points, vitesse_mm_s: e.vitesse_mm_s, hauteur_mm: e.hauteur_mm, ...(e.hauteurs_mm ? { hauteurs_mm: e.hauteurs_mm } : {}) }));
}
export function corpsApercu(etatProjet, chemins) {
  return { pose: etatProjet.piece.pose, chemins, hauteur_mm: etatProjet.recette.hauteur_mm,
    trajet: { marge: etatProjet.recette.hauteur_deplacement_mm, elements: elementsApercu(etatProjet) } };
}
export const cleApercu = (etatProjet, chemins, empreinte) => JSON.stringify([etatProjet.piece.id, empreinte, corpsApercu(etatProjet, chemins)]);
// Bouton « save height » : inactif tant que l'enregistrement serait refusé, avec la marche à suivre.
export function etatSauvegarde({ ici, enCours, z, marge }) {
  if (!ici || enCours) return { actif: false, aide: "" };
  if (z !== null && z < marge) {
    return { actif: false, aide: `Tip still too high (Z ${z.toFixed(1)}): lower it with ▼ Down to the dispensing gap. Saving needs at least Z ${marge.toFixed(1)} (Z increases going down).` };
  }
  return { actif: true, aide: "" };
}
export const refusAiguille = (info) => (info && info.enregistree ? null : "Set your needle first (Bench › Needle).");

function image(grille) {
  const c = document.createElement("canvas"); c.width = grille.nx; c.height = grille.ny;
  const ctx = c.getContext("2d"), px = ctx.createImageData(grille.nx, grille.ny);
  grille.h.forEach((h, i) => {
    const [r, v, b] = couleurHauteur(h, grille.hauteur_max);
    px.data.set([r, v, b, h > 0 ? 235 : 0], i * 4);
  });
  ctx.putImageData(px, 0, 0);
  return c.toDataURL();
}

// Corps de `/api/apercu` (projet sans pièce STL : plateau nu ou pièce plate d'épaisseur connue).
export function corpsApercuPlat(etatProjet) {
  const { recette } = etatProjet;
  return { elements: elementsApercu(etatProjet), epaisseur_mm: recette.epaisseur_mm || 0, hauteur_deplacement_mm: recette.hauteur_deplacement_mm };
}

// Suit la pièce du projet : image du relief (une fois par pièce) et aperçu (hauteurs, refus) après chaque changement.
// Sans pièce : seulement le trajet (vue 3D du plateau).
export function creerSuiviPiece({ appeler, projet, onChange, getBrouillon = () => null, delaiMs = 350, vue3dOuverte = () => true }) {
  let relief = null, apercu = null, trajet = [], aiguille = null, erreur = "", cleRelief = "", cle = "", minuteur = null, demonte = false;
  // les éléments, puis le tracé en cours (visible en 3D avant validation)
  const chemins = () => { const b = getBrouillon(); return [...cheminsDuProjet(projet.etat().elements), ...(b && b.points.length ? [b.points] : [])]; };
  async function actualiser() {
    const { piece } = projet.etat(), demandee = cle;
    if (!piece) {
      try {
        const a = await appeler("/api/apercu", { methode: "POST", corps: corpsApercuPlat(projet.etat()) });
        if (demonte || demandee !== cle) return;
        apercu = null; trajet = a.trajet || []; erreur = "";
      } catch (e) { if (demandee !== cle) return; erreur = e.message || String(e); trajet = []; cle = ""; }
      if (!demonte) onChange();
      return;
    }
    try {
      if (!relief || relief.id !== piece.id) {
        const g = await appeler(`/api/piece/${piece.id}/relief?pas=1`);
        if (demonte) return;
        relief = { id: piece.id, grille: g, url: image(g) };
      }
      const a = await appeler(`/api/piece/${piece.id}/apercu`, { methode: "POST", corps: corpsApercu(projet.etat(), chemins()) });
      if (demonte || demandee !== cle) return;                  // le dessin a changé : une demande plus récente suit
      apercu = a.chemins; trajet = a.trajet || []; erreur = "";
    } catch (e) {
      if (demandee !== cle) return;
      erreur = e.message || String(e); apercu = null; trajet = []; cle = "";
    }
    if (!demonte) onChange();
  }
  function suivre() {
    const { piece, elements } = projet.etat();
    if (!piece) {
      relief = apercu = null; cleRelief = "";
      if (!elements.length || !vue3dOuverte()) { trajet = []; erreur = ""; cle = ""; clearTimeout(minuteur); return; }
      const plate = JSON.stringify(["plat", aiguille && aiguille.empreinte, corpsApercuPlat(projet.etat())]);
      if (plate === cle) return;
      cle = plate; clearTimeout(minuteur);
      if (trajet.length) trajet = [];
      minuteur = setTimeout(actualiser, delaiMs);
      return;
    }
    const suivante = cleApercu(projet.etat(), chemins(), aiguille && aiguille.empreinte);
    if (suivante === cle) return;
    cle = suivante; clearTimeout(minuteur);
    if (trajet.length) trajet = [];                            // jamais d'animation d'un dessin qui n'existe plus
    minuteur = setTimeout(actualiser, cleRelief === piece.id ? delaiMs : 0);
    cleRelief = piece.id;
  }
  return {
    suivre,
    relief: () => (projet.etat().piece && relief && relief.id === projet.etat().piece.id ? relief : null),
    apercu: () => apercu,
    trajet: () => trajet,
    aiguille: () => aiguille,
    definirAiguille(info) { aiguille = info; },
    refus: () => (apercu || []).flatMap((c, i) => c.refus.map((r) => ({ element: i + 1, ...r }))),      // le dernier peut être le tracé en cours
    erreur: () => erreur,
    demonter() { demonte = true; clearTimeout(minuteur); },
  };
}
