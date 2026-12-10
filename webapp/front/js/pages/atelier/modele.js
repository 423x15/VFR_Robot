// Modèle d'éléments de l'Atelier : logique pure. Repère du plateau : u vers la droite, v vers l'avant, en mm.
// Un réglage à null sur un élément est hérité de la recette.
import { decimale } from "../../format.js";
import { parcoursRemplissage, ERREUR_RECOUPE } from "./remplissage.js";
import { recouvrementEffectif } from "./recouvrement.js";
import { libelleProfil, borneDuree, borneVitesse, borneHauteur, borneHauteurDeplacement, borneLatence, borneJonction, borneCourbure } from "./profils.js";
import { echantillonnerCourbe, positionPoigneeRayon } from "./courbe.js";
import { cheminSinusoide, poigneesSinusoide, cheminCercle, cheminSpirale } from "./formes.js";

const NOMS_FORMES = {
  libre: "Freehand bead", ligne: "Line", rectangle: "Rectangle",
  cercle: "Circle", spirale: "Spiral", sinusoide: "Sine wave", courbe: "Curve",
};

export function creerElementPoint({ id, x, y }) {
  return { id, type: "point", x, y, duree_s: null, debit_v: null };
}

export function creerElementCordon({ id, forme, chemin, params = {} }) {
  return { id, type: "cordon", forme, params, chemin, profil: null, vitesse_mm_s: null, hauteur_mm: null };
}

// Courbe par points : le chemin est DÉRIVÉ de params.points_cles / params.ferme (voir courbe.js).
export function creerElementCourbe({ id, pointsCles, ferme }) {
  const points_cles = pointsCles.map((p) => ({ ...p }));
  return { ...creerElementCordon({ id, forme: "courbe", chemin: echantillonnerCourbe(points_cles, ferme), params: { points_cles, ferme: !!ferme } }) };
}

// Régénère le chemin d'un élément dont la forme est paramétrique (courbe, sinusoïde) ; les autres sont rendus tels quels.
// La sinusoïde repart des extrémités de son chemin actuel : un élément déplacé garde donc sa place.
export function recalculerChemin(element) {
  if (element.type !== "cordon") return element;
  if (element.forme === "courbe") {
    return { ...element, chemin: echantillonnerCourbe(element.params.points_cles, element.params.ferme) };
  }
  const pr = element.params || {}, centreOk = Array.isArray(pr.centre) && pr.centre.every(Number.isFinite) && Number.isFinite(pr.rayon) && pr.rayon > 0;
  if (element.forme === "cercle" && centreOk) return { ...element, chemin: cheminCercle(pr.centre, pr.rayon) };
  if (element.forme === "spirale" && centreOk && Number.isFinite(pr.tours) && pr.tours > 0) return { ...element, chemin: cheminSpirale(pr.centre, pr.rayon, pr.tours) };
  if (element.forme === "sinusoide" && element.params && Number.isFinite(element.params.amplitude) && Number.isFinite(element.params.periodes) && element.chemin.length >= 2) {
    const p0 = element.chemin[0], p1 = element.chemin[element.chemin.length - 1];
    if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 1e-9) return element;
    return { ...element, chemin: cheminSinusoide(p0, p1, { amplitude: element.params.amplitude, periodes: element.params.periodes }) };
  }
  return element;
}

// Poignées d'un élément : {id, u, v, forme}. Ligne : début/fin (déplaçables, id "<id>#<i>") ; courbe : tous les points clés
// (forme = "coin" : tout point est un coin, de rayon 0 ou arrondi) ; autres cordons : début/fin non déplaçables (id sans « # », ils sélectionnent seulement).
// Durée d'un point : poignée à R = 6 + 30√durée à droite du point (tirer = étirer la durée).
export function poigneePoint(point, recette) {
  return [point.x + 6 + 30 * Math.sqrt(reglagesEffectifs(point, recette).duree_s), point.y];
}
export function dureeDepuisPosition(point, [u, v]) {
  const r = Math.hypot(u - point.x, v - point.y);
  const d = Math.max(0, (r - 6) / 30) ** 2;
  return borneDuree(Math.round(d * 20) / 20);
}

export function poigneesElement(element, mmParPixel = 0.5, recette = null) {
  if (element.type === "point") {
    if (!recette) return [];
    const [u, v] = poigneePoint(element, recette);
    return [{ id: `${element.id}#d`, u, v, forme: "duree" }];
  }
  if (element.type !== "cordon") return [];
  if (element.forme === "courbe") {
    const { points_cles: k, ferme } = element.params;
    const cles = k.map((p, i) => ({ id: `${element.id}#${i}`, u: p.u, v: p.v, forme: "coin" }));
    const rayons = [];
    k.forEach((p, i) => {
      const pos = positionPoigneeRayon(k, ferme, i, 12 * mmParPixel);
      if (pos) rayons.push({ id: `${element.id}#r${i}`, u: pos[0], v: pos[1], forme: "rayon" });
    });
    return [...cles, ...rayons];
  }
  if ((element.forme === "cercle" || element.forme === "spirale") && element.params && Array.isArray(element.params.centre) && Number.isFinite(element.params.rayon)) {
    // poignée de taille « R » : à droite du cercle, au bout extérieur de la spirale (tirer = plus grand / plus petit)
    const [cu, cv] = element.params.centre, r = element.params.rayon;
    const [u, v] = element.forme === "cercle" ? [cu + r, cv] : element.chemin[element.chemin.length - 1];
    return [{ id: element.id, u: element.chemin[0][0], v: element.chemin[0][1], forme: "debut" }, { id: `${element.id}#R`, u, v, forme: "taille" }];
  }
  if (element.forme === "sinusoide" && element.params && Number.isFinite(element.params.amplitude) && Number.isFinite(element.params.periodes)) {
    return poigneesSinusoide(element.chemin, element.params).map((h) => ({ id: `${element.id}#${h.id}`, u: h.u, v: h.v, forme: h.id === "a" ? "amplitude" : "periode" }));
  }
  const dernier = element.chemin.length - 1;
  return [0, dernier].map((i) => ({ id: element.forme === "ligne" ? `${element.id}#${i}` : element.id,
    u: element.chemin[i][0], v: element.chemin[i][1], forme: "extremite" }));
}

export function longueurChemin(chemin) {
  let total = 0;
  for (let i = 1; i < chemin.length; i++) {
    total += Math.hypot(chemin[i][0] - chemin[i - 1][0], chemin[i][1] - chemin[i - 1][1]);
  }
  return total;
}

export function reglagesEffectifs(element, recette) {
  const propre = (v, defaut) => (v === null || v === undefined ? defaut : v);
  return {
    vitesse_mm_s: recette.vitesse_mm_s,           // une seule vitesse de dosage, celle du Banc (accélérations du robot)
    hauteur_mm: propre(element.hauteur_mm, recette.hauteur_mm),
    debit_v: propre(element.debit_v, recette.debit_v),
    duree_s: propre(element.duree_s, recette.duree_point_s),
  };
}

function libelleDebit(element, recette) {
  if (element.profil) return libelleProfil(element.profil);
  return `${decimale(reglagesEffectifs(element, recette).debit_v, 1)} V`;
}

// Nom affiché d'un élément (titre de la vue élément, liste) : un rectangle est une courbe marquée `modele`.
export function nomElement(element) {
  if (element.type === "point") return "Dot";
  if (element.forme === "courbe" && element.params && element.params.modele === "rectangle") return "Rectangle";
  const t = element.params && element.params.texte;               // trait d'un message (outil Text)
  if (t && typeof t.lettre === "string") return `Text “${t.lettre}”`;
  return NOMS_FORMES[element.forme] || "Bead";
}

// Suffixe du résumé d'une forme remplie (vide sinon).
function suffixeRemplissage(element, elements) {
  if (!element.remplissage) return "";
  const { passes, erreur } = parcoursRemplissage(element, elements);
  if (erreur === ERREUR_RECOUPE) return " · cannot be filled";
  return passes.length ? ` · filled, ${decimale(element.remplissage.ecart_mm, 1).replace(/\.0$/, "")} mm` : " · too small to fill";
}

export function resumeElement(element, recette, elements = []) {
  if (element.type === "point") {
    const r = reglagesEffectifs(element, recette);
    return `Dot · ${decimale(r.duree_s, 2)} s · ${decimale(r.debit_v, 1)} V`;
  }
  const nom = nomElement(element);
  const taille = element.forme === "cercle" && element.params && element.params.rayon
    ? `Ø ${Math.round(element.params.rayon * 2)} mm`
    : `${Math.round(longueurChemin(element.chemin))} mm`;
  return `${nom} · ${taille} · ${libelleDebit(element, recette)}${suffixeRemplissage(element, elements)}`;
}

// Sous-chemins dosés d'un cordon : son contour (sauf remplissage sans contour) puis ses passes de remplissage.
export function cheminsDoses(element, elements = []) {
  const { passes } = parcoursRemplissage(element, elements);
  if (!passes.length) return [element.chemin];
  return element.remplissage.contour ? [element.chemin, ...passes] : passes;
}

// Longueur parcourue en plus sur le contour d'une forme fermée (recouvrement de jonction), s'il est dosé.
function supplementRecouvrement(element, elements, recette) {
  const sansContour = element.remplissage && !element.remplissage.contour && parcoursRemplissage(element, elements).passes.length;
  return sansContour ? 0 : recouvrementEffectif(element, recette);
}

export function dureeElement(element, recette, elements = []) {
  const r = reglagesEffectifs(element, recette);
  if (element.type === "point") return r.duree_s;
  const longueur = cheminsDoses(element, elements).reduce((s, c) => s + longueurChemin(c), 0);
  return (longueur + supplementRecouvrement(element, elements, recette)) / r.vitesse_mm_s;
}

export function dureeTotale(elements, recette) {
  return elements.reduce((s, e) => s + dureeElement(e, recette), 0);
}

// Durée estimée de l'exécution complète : dosage + déplacements à vide (montées/descentes à la vitesse d'approche, trajets XY
// entre éléments) + retrait des points. Le premier trajet XY depuis 0/0/0 et le retour final en XY ne sont pas comptés
// (position de départ inconnue ici) : seule leur partie verticale l'est. `vApproche` = vitesse_approche_mm_s du Banc ;
// `zDeplacement` = Z absolu de déplacement (distance depuis 0/0/0), 0 s'il est inconnu (zéro du plateau non mesuré).
// Montée / descente d'un élément = hauteur de déplacement - hauteur de dépose (au-dessus de la surface).
export const SUPPLEMENT_POINT_S = 0.2;        // pause avant retrait + retrait d'un point
export function dureeEstimee(elements, recette, vApproche, zDeplacement = 0) {
  const v = vApproche > 0 ? vApproche : 30;
  const zDep = zDeplacement > 0 ? zDeplacement : 0;
  let total = elements.length ? zDep / v : 0;              // 0/0/0 -> Z de déplacement
  let fin = null;
  for (const e of elements) {
    const r = reglagesEffectifs(e, recette);
    // une forme remplie = plusieurs cordons à la suite (contour, passes) : chacun a son trajet, sa descente et sa remontée
    for (const c of e.type === "point" ? [[[e.x, e.y]]] : cheminsDoses(e, elements)) {
      const debut = c[0];
      if (fin) total += Math.hypot(debut[0] - fin[0], debut[1] - fin[1]) / v;
      total += 2 * Math.max(0, (recette.hauteur_deplacement_mm || 0) - r.hauteur_mm) / v;   // descente puis remontée
      total += e.type === "point" ? Math.max(1, Math.round(r.duree_s * 10)) / 10 + SUPPLEMENT_POINT_S : longueurChemin(c) / r.vitesse_mm_s;
      fin = c[c.length - 1];
    }
    if (e.type !== "point") total += supplementRecouvrement(e, elements, recette) / r.vitesse_mm_s;
  }
  return total + (elements.length ? zDep / v : 0);         // retour : Z de déplacement -> 0
}

// Z absolu de déplacement approché pour la durée estimée : zéro du plateau (plan_z.z0) moins la hauteur de déplacement
// au-dessus de la surface la plus haute (épaisseur, ou hauteur max de la pièce). 0 si le zéro n'est pas mesuré.
export function zDeplacementApproche(config, etat) {
  const z0 = config && config.calibration && config.calibration.plan_z && config.calibration.plan_z.z0;
  if (!(typeof z0 === "number" && Number.isFinite(z0))) return 0;
  const surface = etat.piece ? etat.piece.hauteur_max || 0 : etat.recette.epaisseur_mm || 0;
  return Math.max(0, z0 - surface - (etat.recette.hauteur_deplacement_mm || 0));
}

export function recetteInitiale(config) {
  const c = config || {};
  const nb = (v, defaut) => (typeof v === "number" && Number.isFinite(v) ? v : defaut);
  return {
    nom: "", materiau: "",
    vitesse_mm_s: nb(c.vitesse_avance_mm_s, 50),
    // hauteurs en mm au-dessus de la surface (plateau + épaisseur, ou pièce) ; le serveur en déduit les Z du robot
    hauteur_mm: nb(c.hauteur_depot_mm, 5),
    hauteur_deplacement_mm: nb(c.hauteur_deplacement_mm, 20),
    epaisseur_mm: 0,
    debit_v: 3,
    duree_point_s: 0.3,
    // rampe de jonction des formes fermées (Bench › Seam ramp)
    jonction_mm: nb(c.jonction && c.jonction.longueur_mm, 30),
    jonction_courbure: nb(c.jonction && c.jonction.courbure, 0),
    // latence du dosage : celle réglée dans le Banc pour le matériau, sinon 0,2 s
    pre_dosage_s: nb(c.materiau && c.materiau.pre_dosage_s, nb(c.pre_dosage_s, 0.2)),
  };
}

// Vitesse de dosage, hauteurs par défaut et latence se règlent UNIQUEMENT dans le Banc (Heights and speeds) : l'Atelier
// n'a pas de champ pour elles. La recette ouverte (y compris une recette enregistrée avec d'autres valeurs) est donc
// réalignée sur la config à chaque lecture. Renvoie les valeurs à changer, ou null. Une valeur illisible n'est pas reprise.
export function ecartsAuBanc(recette, config) {
  const c = config || {}, fini = (v) => typeof v === "number" && Number.isFinite(v);
  const latence = c.materiau && fini(c.materiau.pre_dosage_s) ? c.materiau.pre_dosage_s : c.pre_dosage_s;
  const banc = { vitesse_mm_s: c.vitesse_avance_mm_s, hauteur_mm: c.hauteur_depot_mm, hauteur_deplacement_mm: c.hauteur_deplacement_mm, pre_dosage_s: latence,
    jonction_mm: c.jonction && c.jonction.longueur_mm, jonction_courbure: c.jonction && c.jonction.courbure };
  // comparées BORNÉES comme la recette les garde : une valeur du Banc hors bornes ne serait sinon jamais « égale »
  const bornes = { vitesse_mm_s: borneVitesse, hauteur_mm: borneHauteur, hauteur_deplacement_mm: borneHauteurDeplacement, pre_dosage_s: borneLatence,
    jonction_mm: borneJonction, jonction_courbure: borneCourbure };
  const ecarts = Object.fromEntries(Object.entries(banc).filter(([, v]) => fini(v)).map(([k, v]) => [k, bornes[k](v)]).filter(([k, v]) => recette[k] !== v));
  return Object.keys(ecarts).length ? ecarts : null;
}

// Réordonnancement par glisser dans la liste : position d'insertion = nombre de lignes (hors celle qu'on déplace)
// dont le milieu est au-dessus du pointeur.
export function indexDepuisY(y, milieux) {
  return milieux.filter((m) => m < y).length;
}

// Rayon d'affichage (pixels écran) d'un point de dosage : proportionnel à sa durée, comme la maquette.
export function rayonPoint(duree_s) {
  return Math.min(20, Math.max(6, 9 + (duree_s - 0.3) * 10));
}

// Ce au-dessus de quoi se mesurent les hauteurs, pour les libellés : la pièce 3D posée, la surface (feuille, boîte) s'il y a
// une épaisseur, sinon la table.
export const surfaceNommee = (etat) => {
  if (etat && etat.piece) return "the part";
  return etat && etat.recette && etat.recette.epaisseur_mm > 0 ? "the surface" : "the table";
};

// ---- Cadre de sélection (Select : glisser sur le vide) : un élément est pris dès qu'il TOUCHE le cadre {u0, v0, u1, v1}
// (u0 <= u1, v0 <= v1) : un point dedans, ou un segment de son chemin qui le traverse.
const dansCadre = ([u, v], c) => u >= c.u0 && u <= c.u1 && v >= c.v0 && v <= c.v1;
function segmentCoupeCadre([a, b], [c, d], cadre) {
  // Liang-Barsky : portion [t0, t1] du segment à l'intérieur du cadre
  let t0 = 0, t1 = 1;
  const du = c - a, dv = d - b;
  for (const [p, q] of [[-du, a - cadre.u0], [du, cadre.u1 - a], [-dv, b - cadre.v0], [dv, cadre.v1 - b]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}
export function elementsDansCadre(elements, cadre) {
  return elements.filter((e) => {
    if (e.type === "point") return dansCadre([e.x, e.y], cadre);
    const ch = e.chemin || [];
    if (ch.some((p) => dansCadre(p, cadre))) return true;
    for (let i = 0; i + 1 < ch.length; i++) if (segmentCoupeCadre(ch[i], ch[i + 1], cadre)) return true;
    return false;
  }).map((e) => e.id);
}
