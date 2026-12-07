// Panneau « Import image » : l'image posée en transparence sur le plateau, ses contours détectés (atelier/image-contours.js),
// le choix des formes (un appui sur une forme du plateau la retire / la remet) et la création d'un cordon fermé par forme.
// Tout se passe dans le navigateur ; l'image n'est pas enregistrée (seuls les cordons créés restent dans le projet).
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

async function lireImage(fichier) {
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

export function monterImagePanneau(racine, { fichier, getPlateau, onChange, onCreer, onFermer }) {
  let demonte = false, image = null, resultat = { contours: [], seuil: 127, trop: false }, minuteur = null;
  const plateau = getPlateau();
  const pose = { u: plateau.largeur / 2, v: plateau.profondeur / 2, largeur_mm: Math.min(LARGEUR_DEFAUT_MM, plateau.largeur) };
  const reglages = { seuil: null, inverser: false, tailleMinMm: 2 };
  const exclus = new Set();

  const bloc = el("div", "bloc");
  const bFermer = el("button", "btn sm", "✕ Close"); bFermer.type = "button"; bFermer.setAttribute("aria-label", "Close the image import");
  const entete = el("div", "entete-el"); entete.append(el("h4", "", "Image"), bFermer);
  const titre = el("p", "point-titre", fichier.name);
  const msg = el("div", "alerte warn"); msg.setAttribute("role", "status");
  const champ = (libelle, unite, attrs, lire, ecrire) => {
    const ligne = el("div", "champ"), saisie = el("input", "val");
    Object.assign(saisie, attrs); saisie.setAttribute("aria-label", libelle);
    const droite = el("div"); droite.style.cssText = "display:flex;align-items:center"; droite.append(saisie);
    if (unite) droite.append(el("span", "unite", unite));
    ligne.append(el("label", "", libelle), droite);
    saisie.addEventListener(attrs.type === "range" ? "input" : "change", () => ecrire(Number(saisie.value)));
    return { ligne, actualiser: () => { if (document.activeElement !== saisie) saisie.value = String(lire()); } };
  };
  // Position et taille : à la souris sur le plateau (glisser l'image, tirer un coin). Ici seulement les réglages fins, repliés.
  const champs = [
    champ("Light / dark threshold", "", { type: "range", min: "1", max: "254", step: "1" }, () => resultat.seuil, (v) => { reglages.seuil = v; recalculer(true); }),
    champ("Remove specks under", "mm", { type: "number", step: "0.5", min: "0" }, () => reglages.tailleMinMm,
      (v) => { if (Number.isFinite(v) && v >= 0) { reglages.tailleMinMm = v; recalculer(true); } }),
  ];
  champs[0].ligne.title = "Which grey counts as part of the drawing. Set automatically; move it until the outlines look right.";
  champs[1].ligne.title = "Shapes smaller than this (dust, tiny text) are not kept.";
  const inverser = el("label", "securite"), caseInv = el("input"); caseInv.type = "checkbox";
  inverser.append(caseInv, el("span", "", "Invert (light drawing on a dark background)"));
  const fin = el("details", "reglages-fins"), resumeFin = el("summary", "", "Fine-tune");
  fin.append(resumeFin, ...champs.map((c) => c.ligne), inverser);
  caseInv.addEventListener("change", () => { reglages.inverser = caseInv.checked; reglages.seuil = null; recalculer(true); });
  const compte = el("p", "hint");
  const bCreer = el("button", "btn pri", "Create beads"); bCreer.type = "button"; bCreer.disabled = true;
  const bTous = el("button", "btn sm", "Select all"); bTous.type = "button";
  bTous.addEventListener("click", () => { exclus.clear(); rendre(); });
  const aide = el("p", "hint", "Drag the image to move it, pull a corner to resize it, tap a shape to leave it out.");
  bloc.append(entete, titre, msg, aide, compte, bTous, bCreer, fin);
  bCreer.title = "Each selected shape becomes a closed bead you can edit like any other.";
  racine.replaceChildren(bloc);

  const montrer = (texte, genre = "warn") => { msg.hidden = !texte; msg.textContent = texte || ""; msg.className = "alerte " + genre; };

  function calculer(nouveauxContours) {
    if (!image) return;
    resultat = contoursDeLImage(image, pose, reglages);
    if (nouveauxContours) exclus.clear();
    rendre();
  }
  // les contours suivent la pose tout de suite ; un réglage de détection (curseur) est regroupé
  function recalculer(nouveauxContours = false) {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => { if (!demonte) calculer(nouveauxContours); }, 80);
  }

  function rendre() {
    if (demonte) return;
    champs.forEach((c) => c.actualiser());
    const n = resultat.contours.length - [...exclus].filter((i) => i < resultat.contours.length).length;
    compte.textContent = image ? `${n} / ${resultat.contours.length} shapes selected${resultat.trop ? " (only the 60 largest are kept)" : ""}` : "";
    bCreer.textContent = n > 1 ? `Create ${n} beads` : "Create bead";
    bCreer.disabled = !image || n === 0;
    if (image && !resultat.contours.length) montrer("No shape found: move Detail, or try Invert.");
    else if (image) montrer("");
    onChange();
  }

  bCreer.addEventListener("click", () => {
    const r = cordonsDesFormes(resultat.contours, exclus, getPlateau());
    if (r.erreur) { montrer(r.erreur, "err"); return; }
    onCreer(r.cordons);
  });
  bFermer.addEventListener("click", () => onFermer());

  (async () => {
    montrer("Reading the image…");
    try {
      image = await lireImage(fichier);
      if (demonte) { URL.revokeObjectURL(image.url); return; }
      titre.textContent = `${fichier.name} · ${image.l} × ${image.h} px`;
      resultat.seuil = seuilOtsu(niveauxDeGris(image.rgba));
      calculer(true);
    } catch (_) {
      if (!demonte) montrer("This image cannot be read: use a PNG, JPEG, WebP or SVG file.", "err");
    }
  })();

  return {
    // pour le plateau : image en transparence et formes (choisies ou non)
    etat: () => (image ? { url: image.url, u: pose.u, v: pose.v, largeur_mm: pose.largeur_mm, hauteur_mm: (pose.largeur_mm * image.h) / image.l,
      contours: resultat.contours.map((points, i) => ({ points, choisi: !exclus.has(i) })) } : null),
    // appui sur le plateau : la plus petite forme qui contient le point change d'état ; vrai si une forme a été touchée
    basculer(u, v) {
      const i = formeTouchee(resultat.contours, u, v);
      if (i === null) return false;
      if (exclus.has(i)) exclus.delete(i); else exclus.add(i);
      rendre();
      return true;
    },
    // objet saisissable sur le plateau (atelier/manip.js) : glisser = déplacer, coin = taille (proportions gardées)
    manip() {
      if (!image) return null;
      return {
        echelle: true, rotation: false,
        etat: () => ({ u: pose.u, v: pose.v, demiL: pose.largeur_mm / 2, demiP: (pose.largeur_mm * image.h) / image.l / 2, angle: 0 }),
        appliquer: (e) => { pose.u = e.u; pose.v = e.v; pose.largeur_mm = Math.max(5, e.demiL * 2); calculer(false); },
        toucher: (u, v) => this.basculer(u, v),
      };
    },
    demonter() { demonte = true; clearTimeout(minuteur); if (image) URL.revokeObjectURL(image.url); racine.replaceChildren(); },
  };
}

