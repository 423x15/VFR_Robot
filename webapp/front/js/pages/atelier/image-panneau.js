// Image de fond de l'Atelier : posée sur le plateau pour dessiner par-dessus (verrouillée), et, SEULEMENT à la demande, contours
// détectés (atelier/image-contours.js) -> un cordon fermé par forme choisie. Tout se passe dans le navigateur ; l'image n'est pas
// enregistrée dans la recette (seuls les cordons créés restent dans le projet).
import { el } from "../../dom.js";
import { COTE_MAX_PX, contoursDeLImage, seuilOtsu, niveauxDeGris } from "./image-contours.js";
const LARGEUR_DEFAUT_MM = 100;

// Point dans un polygone (règle pair-impair).
export function dedans([u, v], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// Forme touchée : la plus petite dont la boîte (agrandie de `marge` mm, pour les traits fins comme du texte) contient le point.
export function formeTouchee(contours, u, v, marge = 1.5) {
  let meilleure = null, plusPetite = Infinity;
  contours.forEach((c, i) => {
    const xs = c.map((p) => p[0]), ys = c.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (u < x0 - marge || u > x1 + marge || v < y0 - marge || v > y1 + marge) return;
    const a = (x1 - x0) * (y1 - y0);
    if (a < plusPetite) { plusPetite = a; meilleure = i; }
  });
  return meilleure;
}

// Cordons à créer : un cordon fermé (libre) par forme choisie ; refus si une forme sort du plateau.
export function cordonsDesFormes(contours, exclus, plateau) {
  const choisis = contours.filter((_, i) => !exclus.has(i));
  const hors = choisis.some((c) => c.some(([u, v]) => u < 0 || v < 0 || u > plateau.largeur || v > plateau.profondeur));
  if (hors) return { erreur: "Some shapes go outside the table: move or shrink the image.", cordons: [] };
  return { erreur: null, cordons: choisis.map((c) => ({ type: "cordon", forme: "libre", chemin: [...c.map((p) => [...p]), [...c[0]]], params: {} })) };
}

export async function lireImage(fichier) {
  const url = URL.createObjectURL(fichier);
  const img = new Image();
  img.src = url;
  await img.decode();
  const k = Math.min(1, COTE_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
  const l = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement("canvas"); c.width = l; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, l, h);
  return { url, l, h, rgba: ctx.getImageData(0, 0, l, h).data };
}

// Image de fond : centrée, 100 mm de large (bornée au plateau), à vérifier avec le robot.
export async function creerImageFond(fichier, plateau) {
  const image = await lireImage(fichier);
  return { ...image, nom: fichier.name, verifiee: false,
    pose: { u: plateau.largeur / 2, v: plateau.profondeur / 2, largeur_mm: Math.min(LARGEUR_DEFAUT_MM, plateau.largeur) } };
}
export const hauteurImage = (img) => (img.pose.largeur_mm * img.h) / img.l;
export const coinsImage = (img) => {
  const { u, v, largeur_mm: l } = img.pose, h = hauteurImage(img);
  return [[u - l / 2, v - h / 2], [u + l / 2, v - h / 2], [u + l / 2, v + h / 2], [u - l / 2, v + h / 2]];
};

// Curseur « moins de formes ← → plus de formes » : taille minimale des formes gardées, de 20 mm (0) à 0,5 mm (100).
export const tailleMinDepuisCurseur = (c) => Math.round(20 * Math.pow(0.5 / 20, Math.min(100, Math.max(0, c)) / 100) * 10) / 10;

// Panneau « Outlines from the image » : à la demande seulement. Un appui sur une forme du plateau la retire / la remet.
export function monterContoursPanneau(racine, { image, getPlateau, onChange, onCreer, onFermer }) {
  let demonte = false, resultat = { contours: [], seuil: 127, trop: false }, minuteur = null, curseur = 60;
  const reglages = { seuil: null, inverser: false, tailleMinMm: tailleMinDepuisCurseur(60) };
  const exclus = new Set();
  const bloc = el("div", "bloc");
  const compte = el("p", "grand"), msg = el("div", "alerte warn"); msg.hidden = true;
  const ligneCurseur = el("div", "champ"), saisieCurseur = el("input");
  saisieCurseur.type = "range"; saisieCurseur.min = "0"; saisieCurseur.max = "100"; saisieCurseur.value = String(curseur);
  saisieCurseur.setAttribute("aria-label", "Fewer or more shapes");
  ligneCurseur.append(el("label", "", "Fewer ← shapes → more"), saisieCurseur);
  saisieCurseur.addEventListener("input", () => { curseur = Number(saisieCurseur.value); reglages.tailleMinMm = tailleMinDepuisCurseur(curseur); recalculer(); });
  const plus = el("details", "reglages-fins"), seuil = el("input"), caseInv = el("input");
  seuil.type = "range"; seuil.min = "1"; seuil.max = "254"; seuil.setAttribute("aria-label", "Light / dark threshold");
  seuil.title = "Which grey counts as part of the drawing (set automatically)";
  seuil.addEventListener("input", () => { reglages.seuil = Number(seuil.value); recalculer(); });
  caseInv.type = "checkbox";
  caseInv.addEventListener("change", () => { reglages.inverser = caseInv.checked; reglages.seuil = null; recalculer(); });
  const ligneSeuil = el("div", "champ"); ligneSeuil.append(el("label", "", "Light / dark threshold"), seuil);
  const inv = el("label", "securite"); inv.append(caseInv, el("span", "", "Invert (light drawing on a dark background)"));
  plus.append(el("summary", "", "More settings"), ligneSeuil, inv);
  const bAnnuler = el("button", "btn sm", "Cancel"), bCreer = el("button", "btn pri", "Create beads");
  bAnnuler.type = bCreer.type = "button";
  const actions = el("div", "rangee"); actions.append(bAnnuler, bCreer);
  bloc.append(compte, el("p", "hint", "Tap a shape on the table to leave it out."), msg, ligneCurseur, plus, actions);
  racine.replaceChildren(bloc);

  function calculer() {
    resultat = contoursDeLImage(image, image.pose, reglages);
    exclus.clear();
    rendre();
  }
  function recalculer() { clearTimeout(minuteur); minuteur = setTimeout(() => { if (!demonte) calculer(); }, 80); }
  function rendre() {
    if (demonte) return;
    const n = resultat.contours.length - [...exclus].filter((i) => i < resultat.contours.length).length;
    compte.textContent = `${n} shape${n === 1 ? "" : "s"} selected` + (resultat.trop ? " (only the 60 largest)" : "");
    bCreer.textContent = n > 1 ? `Create ${n} beads` : "Create bead";
    bCreer.disabled = n === 0;
    if (document.activeElement !== seuil) seuil.value = String(resultat.seuil);
    msg.hidden = !!resultat.contours.length; msg.textContent = "No shape found: move the slider, or try More settings › Invert.";
    onChange();
  }
  bCreer.addEventListener("click", () => {
    const r = cordonsDesFormes(resultat.contours, exclus, getPlateau());
    if (r.erreur) { msg.hidden = false; msg.className = "alerte err"; msg.textContent = r.erreur; return; }
    onCreer(r.cordons);
  });
  bAnnuler.addEventListener("click", () => onFermer());
  calculer();
  return {
    contours: () => resultat.contours.map((points, i) => ({ points, choisi: !exclus.has(i) })),
    basculer(u, v) {
      const i = formeTouchee(resultat.contours, u, v);
      if (i === null) return false;
      if (exclus.has(i)) exclus.delete(i); else exclus.add(i);
      rendre();
      return true;
    },
    demonter() { demonte = true; clearTimeout(minuteur); racine.replaceChildren(); },
  };
}
