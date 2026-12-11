// Magasin du projet de dessin de l'Atelier : éléments, sélection, recette. Singleton de module (survit au changement
// de page, perdu au rechargement : l'enregistrement durable est le plan Recettes).
import { aDesZAbsolus, convertirHauteurs } from "./migration-hauteurs.js";
import { amplitudeDepuisPosition, periodesDepuisPosition } from "./formes.js";
import { creerPeinture, creerTrait, projeterSurChemin, borneesPinceau } from "./peinture.js";
import { reglagesEffectifs, creerElementPoint, dureeDepuisPosition, creerElementCordon, recalculerChemin, resumeElement, dureeElement, dureeTotale, longueurChemin } from "./modele.js";
import { borner } from "../manuel/debit.js";
import { RAYON_MAX_MM, rayonDepuisPosition, normaliserPointsCles, rayonMaxPoint } from "./courbe.js";
import { restaurer } from "./memoire.js";
import { pieceValide, elementSurPiece, repositionner } from "./piece.js";
import { estFerme, normaliserRemplissage, REMPLISSAGE_DEFAUT } from "./remplissage.js";
import { normaliserProfil, borneVitesse, borneDuree, borneLatence, borneHauteur, borneHauteurDeplacement, borneEpaisseur, borneJonction, borneCourbure } from "./profils.js";

const pointsDe = (e) => (e.type === "point" ? [[e.x, e.y]] : e.chemin);
const borne = (v, a, b) => Math.min(b, Math.max(a, v));
const estCourbe = (el) => el.type === "cordon" && el.forme === "courbe";
// Rectangle = courbe fermée à 4 coins marquée `params.modele` : un seul rayon pour les 4 coins. Toute retouche qui casse la
// forme (sommet déplacé seul, point ajouté ou retiré) retire la marque : l'élément devient une courbe ordinaire.
export const estRectangle = (el) => !!el && estCourbe(el) && el.params.modele === "rectangle";
const sansModele = (el) => { const { modele, ...params } = el.params; return { ...el, params }; };
// Rayon r appliqué à tous les coins (rectangle) ou au seul coin i, borné au plus petit plafond des coins concernés.
const appliquerRayon = (el, i, r) => modifierCourbe(el, (k) => {
  const tous = estRectangle(el);
  const plafond = tous ? Math.min(...k.map((_, j) => rayonMaxPoint(k, el.params.ferme, j))) : RAYON_MAX_MM;
  const rr = borne(r, 0, Math.min(RAYON_MAX_MM, plafond));
  return k.map((p, j) => (tous || j === i ? { ...p, rayon_mm: rr } : p));
});
// Nouvelle courbe après modification de ses points clés (et éventuellement de `ferme`) ; le chemin est régénéré et chaque
// rayon est ramené à son plafond géométrique (un point déplacé peut raccourcir un segment voisin).
const modifierCourbe = (el, fonctionPoints, ferme = el.params.ferme) => recalculerChemin({
  ...el, params: { ...el.params, points_cles: normaliserPointsCles(fonctionPoints(el.params.points_cles), ferme), ferme } });
// Ancien modèle (points « lisse » / « coin ») ou rayon hors plafond : mis au propre au chargement.
const migrerElement = (el) => (estCourbe(el) && el.params && Array.isArray(el.params.points_cles) ? modifierCourbe(el, (k) => k) : el);

// Valeur d'un champ d'élément : null = hérité de la recette, sinon passée par la borne du champ.
const BORNES_ELEMENT = {
  debit_v: (v) => borner(v), vitesse_mm_s: borneVitesse, hauteur_mm: borneHauteur, duree_s: borneDuree,
  profil: (v) => normaliserProfil(v),
  recouvrement_mm: (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0),   // plafonné au tour à l'usage ; null = auto
};
const BORNES_RECETTE = {
  debit_v: (v) => borner(v), vitesse_mm_s: borneVitesse, hauteur_mm: borneHauteur, hauteur_deplacement_mm: borneHauteurDeplacement, epaisseur_mm: borneEpaisseur,
  duree_point_s: borneDuree, pre_dosage_s: borneLatence, jonction_mm: borneJonction, jonction_courbure: borneCourbure, materiau: String, nom: String,
};

function appliquer(table, patch, base) {
  const sortie = { ...base };
  for (const [cle, valeur] of Object.entries(patch)) {
    if (!(cle in table)) continue;
    sortie[cle] = valeur === null && table === BORNES_ELEMENT ? null : table[cle](valeur);
  }
  return sortie;
}

const LIMITE_HISTORIQUE = 50;
// Dessin sous forme de texte (comparaison « modifié ») ; sans pièce, la même forme qu'avant les pièces.
const texte = ({ recette, elements, piece, image_fond = null }) => JSON.stringify({ recette, elements, ...(piece ? { piece } : {}),
  ...(image_fond !== null ? { image_fond } : {}) });

// Image de fond d'une recette (posée par le MCP) : {id, u, v, largeur_mm} ; false = retirée par l'opérateur ; null = le
// projet n'en a pas (l'enregistrement n'y touche alors pas). Hors historique Annuler.
const imageValide = (i) => (i === false ? false : i && /^[0-9a-f]{16}$/.test(i.id) && [i.u, i.v, i.largeur_mm].every(Number.isFinite) && i.largeur_mm > 0
  ? { id: i.id, u: i.u, v: i.v, largeur_mm: i.largeur_mm } : null);
// Ce que l'enregistrement d'une recette envoie.
export const champImage = (i) => (i ? { image_fond: i } : i === false ? { image_fond: null } : {});

function reglerCercleSpirale(el, { rayon, tours } = {}, plateau = null) {
  const params = { ...el.params }, [cu, cv] = params.centre;
  if (Number.isFinite(rayon)) {
    const maxi = plateau ? Math.max(1, Math.min(cu, plateau.largeur - cu, cv, plateau.profondeur - cv)) : 500;
    params.rayon = borne(rayon, 1, maxi);
  }
  if (el.forme === "spirale" && Number.isFinite(tours)) params.tours = borne(Math.round(tours * 2) / 2, 0.5, 20);
  return recalculerChemin({ ...el, params });
}

function translater(el, dx, dy) {
  if (el.type === "point") return { ...el, x: el.x + dx, y: el.y + dy };
  const deplace = { ...el, chemin: el.chemin.map(([u, v]) => [u + dx, v + dy]) };
  if (el.forme === "courbe") deplace.params = { ...el.params, points_cles: el.params.points_cles.map((k) => ({ ...k, u: k.u + dx, v: k.v + dy })) };
  if (el.params && Array.isArray(el.params.centre)) deplace.params = { ...el.params, centre: [el.params.centre[0] + dx, el.params.centre[1] + dy] };
  return deplace;
}

// Élément posé sur la pièce, quand sa pose change. Sans rotation : simple translation (la forme garde tous ses réglages).
// Avec rotation : le tracé tourne ; une spirale (dont l'orientation n'est pas un paramètre) devient un tracé libre, un
// rectangle devient une courbe ordinaire.
function suivrePiece(el, avant, apres) {
  if (avant.angle_deg === apres.angle_deg) return translater(el, apres.u - avant.u, apres.v - avant.v);
  const tourner = (p) => repositionner(p, avant, apres);
  if (el.type === "point") { const [x, y] = tourner([el.x, el.y]); return { ...el, x, y }; }
  const chemin = el.chemin.map(tourner);
  if (el.remplissage) el = { ...el, remplissage: normaliserRemplissage({ ...el.remplissage, angle_deg: el.remplissage.angle_deg + apres.angle_deg - avant.angle_deg }) };
  if (el.forme === "spirale") return { ...el, forme: "libre", params: {}, chemin };
  if (estCourbe(el)) {
    const sans = sansModele(el);
    return { ...sans, chemin, params: { ...sans.params, points_cles: sans.params.points_cles.map((k) => { const [u, v] = tourner([k.u, k.v]); return { ...k, u, v }; }) } };
  }
  if (el.params && Array.isArray(el.params.centre)) return { ...el, chemin, params: { ...el.params, centre: tourner(el.params.centre) } };
  return { ...el, chemin };
}

export function creerProjet(recette) {
  // selection : l'élément ouvert à droite (un seul) ; groupe : 2 éléments ou plus sélectionnés ensemble (cadre, Maj + clic,
  // Select all), jamais en même temps qu'une sélection simple.
  let etat = { recette: { ...recette }, elements: [], selection: null, groupe: [], piece: null, image_fond: null };
  let compteur = 0;
  let source = null;                     // recette enregistrée dont vient le projet : {id, instantane}
  let abonnes = [];
  let trait = null;                      // trait de pinceau en cours (voir debutTrait)
  let suiveurs = null;                   // éléments emportés par la pièce : {piece (id), elements, ids} (voir reglerPose)
  // Annuler / rétablir : instantanés {recette, elements} (l'état est immuable : pas de copie profonde). Une étape est prise
  // AVANT chaque changement du dessin ou de la recette ; une sélection seule n'en crée pas. Pendant un geste (glisser, trait
  // de pinceau) seul le premier changement empile : tout le geste s'annule d'un coup.
  let passe = [], futur = [], geste = null;
  // Champs de recette posés automatiquement (Z repris du Bench) : réappliqués sur tout instantané restauré, sinon un
  // Ctrl+Z sur un dessin ramènerait en silence l'ancienne hauteur de dépôt.
  let recetteAuto = {};
  const instantane = () => ({ recette: etat.recette, elements: etat.elements, piece: etat.piece });
  const changer = (suite, { historique = true } = {}) => {
    const modifie = ["elements", "recette", "piece"].some((k) => k in suite && suite[k] !== etat[k]);
    if (historique && modifie && !(geste && geste.empile)) {
      passe.push(instantane()); if (passe.length > LIMITE_HISTORIQUE) passe.shift();
      futur = [];
      if (geste) geste.empile = true;
    }
    etat = { ...etat, ...suite }; for (const fn of abonnes) fn(etat);
  };
  const viderHistorique = () => { passe = []; futur = []; geste = null; recetteAuto = {}; };
  const restaurerInstantane = (cible) => changer({ ...cible, recette: { ...cible.recette, ...recetteAuto },
    selection: cible.elements.some((e) => e.id === etat.selection) ? etat.selection : null, groupe: [] }, { historique: false });
  const indexDe = (id) => etat.elements.findIndex((e) => e.id === id);
  const remplacer = (id, fn) => {
    let change = false;
    const elements = etat.elements.map((e) => { if (e.id !== id) return e; const n = fn(e); change = n !== e; return n; });
    if (change) changer({ elements });
  };

  const projet = {
    etat: () => etat,
    abonner(fn) { abonnes.push(fn); return () => { abonnes = abonnes.filter((x) => x !== fn); }; },

    // ---- Annuler / rétablir (Ctrl+Z / Ctrl+Maj+Z) : renvoient false s'il n'y a rien à faire.
    annuler() { if (!passe.length) return false; futur.push(instantane()); restaurerInstantane(passe.pop()); return true; },
    retablir() { if (!futur.length) return false; passe.push(instantane()); restaurerInstantane(futur.pop()); return true; },
    peutAnnuler: () => passe.length > 0,
    peutRetablir: () => futur.length > 0,
    debutGeste() { geste = { empile: false }; },
    finGeste() { geste = null; },
    viderHistorique,

    ajouter(brouillons) {
      if (!brouillons.length) return [];
      const crees = brouillons.map((b) => {
        const id = `e${++compteur}`;
        return b.type === "point" ? creerElementPoint({ id, x: b.x, y: b.y })
          : migrerElement(recalculerChemin(creerElementCordon({ id, forme: b.forme, chemin: b.chemin.map((p) => [...p]), params: structuredClone(b.params) })));
      });
      changer({ elements: [...etat.elements, ...crees], selection: crees.length ? crees[crees.length - 1].id : etat.selection,
        groupe: crees.length ? [] : etat.groupe });     // le nouvel élément est ouvert seul : jamais groupe ET sélection
      return crees.map((e) => e.id);
    },
    supprimer(id) {
      changer({ elements: etat.elements.filter((e) => e.id !== id), selection: etat.selection === id ? null : etat.selection,
        groupe: etat.groupe.filter((g) => g !== id) });
    },
    // ---- Recettes : le projet vient d'une recette enregistrée (ou non) et sait s'il a été modifié depuis.
    instantane: () => texte(etat),
    source: () => source,
    modifie: () => (source ? projet.instantane() !== source.instantane : etat.elements.length > 0 || !!etat.piece),
    // `instantane` : le dessin tel qu'il a été ENVOYÉ (une retouche faite pendant l'envoi reste « modifiée »).
    marquerEnregistre(id, version = null, instantane = null) { source = { id, version, instantane: instantane ?? projet.instantane() }; for (const fn of abonnes) fn(etat); },
    reglerImageFond(image) { changer({ image_fond: imageValide(image) }, { historique: false }); },
    charger({ id = null, version = null, recette, elements, piece = null, image_fond = null, instantane = null }) {
      // une pièce rechargée garde sa pose, jamais sa hauteur : aiguille ou pièce ont pu changer, on revérifie à l'œil
      const copie = structuredClone({ recette, elements, piece: pieceValide(piece) ? { ...piece, z0: null, verifiee: false } : null, image_fond: imageValide(image_fond) });
      const num = copie.elements.map((e) => Number(/^e(\d+)$/.exec(e.id || "")?.[1] || 0));
      compteur = Math.max(0, ...num);
      source = id ? { id, version, instantane: instantane ?? texte(copie) } : null;
      changer({ recette: copie.recette, elements: copie.elements.map(migrerElement), piece: copie.piece, image_fond: copie.image_fond, selection: null, groupe: [] }, { historique: false });
      viderHistorique();
    },
    // Anciens Z absolus (projets et recettes d'avant le 2026-12-07) convertis en hauteurs dès que le zéro du plateau est connu.
    // Hors historique ; renvoie le résultat (converti, ajustes) pour le signaler à l'opérateur.
    convertirAnciensZ(calib) {
      const r = convertirHauteurs({ recette: etat.recette, elements: etat.elements, piece: etat.piece }, calib);
      if (r.converti) changer({ recette: r.recette, elements: r.elements }, { historique: false });
      return r;
    },
    aDesZAbsolus: () => aDesZAbsolus(etat),
    // `annulable` : « Clear » de l'Atelier (Ctrl+Z ramène le dessin) ; sinon un nouveau projet repart d'un historique vide.
    nouveau(recette, { annulable = false } = {}) {
      if (!annulable) compteur = 0;
      source = null;
      changer({ recette: { ...recette }, elements: [], selection: null, groupe: [], piece: null, image_fond: null }, { historique: annulable });
      if (!annulable) viderHistorique();
    },

    selectionner(id) { if (id !== etat.selection || etat.groupe.length) changer({ selection: id, groupe: [] }); },

    // ---- Sélection multiple : 2 éléments ou plus = groupe (rien d'ouvert à droite) ; 1 = sélection simple.
    selectionnes: () => (etat.groupe.length ? [...etat.groupe] : etat.selection ? [etat.selection] : []),
    selectionnerPlusieurs(ids) {
      const voulus = new Set(ids);
      const garde = etat.elements.filter((e) => voulus.has(e.id)).map((e) => e.id);   // ordre de la liste, ids inconnus écartés
      if (garde.length >= 2) changer({ selection: null, groupe: garde });
      else changer({ selection: garde[0] || null, groupe: [] });
    },
    basculerSelection(id) {
      const actuels = projet.selectionnes();
      projet.selectionnerPlusieurs(actuels.includes(id) ? actuels.filter((x) => x !== id) : [...actuels, id]);
    },
    toutSelectionner() { projet.selectionnerPlusieurs(etat.elements.map((e) => e.id)); },
    // Supprime tout ce qui est sélectionné, en une seule étape d'annulation ; renvoie le nombre d'éléments retirés.
    supprimerSelection() {
      const retires = new Set(projet.selectionnes());
      if (!retires.size) return 0;
      changer({ elements: etat.elements.filter((e) => !retires.has(e.id)), selection: null, groupe: [] });
      return retires.size;
    },

    reordonner(id, nouvelIndex) {
      const i = indexDe(id);
      if (i < 0) return;
      const liste = [...etat.elements];
      const [e] = liste.splice(i, 1);
      liste.splice(borne(nouvelIndex, 0, liste.length), 0, e);
      changer({ elements: liste });
    },
    monter(id) { projet.reordonner(id, indexDe(id) - 1); },
    descendre(id) { projet.reordonner(id, indexDe(id) + 1); },

    // Un élément du groupe entraîne tout le groupe : il se déplace d'un bloc et s'arrête quand l'un d'eux touche le bord.
    deplacer(id, du, dv, plateau) {
      const ids = new Set(etat.groupe.includes(id) ? etat.groupe : [id]);
      const pts = etat.elements.filter((e) => ids.has(e.id)).flatMap(pointsDe);
      if (!pts.length) return;
      const us = pts.map((p) => p[0]), vs = pts.map((p) => p[1]);
      // Le 0 reste toujours permis : un élément déjà hors plateau ne fait ni sauter les autres, ni sortir davantage.
      const dx = borne(du, Math.min(0, -Math.min(...us)), Math.max(0, plateau.largeur - Math.max(...us)));
      const dy = borne(dv, Math.min(0, -Math.min(...vs)), Math.max(0, plateau.profondeur - Math.max(...vs)));
      changer({ elements: etat.elements.map((e) => (ids.has(e.id) ? translater(e, dx, dy) : e)) });
    },
    deplacerPoignee(id, index, u, v, plateau, mmParPixel = 0.5) {
      remplacer(id, (el) => {
        if (el.type === "point") return index === "d" ? { ...el, duree_s: dureeDepuisPosition(el, [u, v]) } : el;
        if (el.type !== "cordon") return el;
        if (typeof index === "string") {                                   // clés non numériques : "r<i>" rayon d'un coin, "a"/"p" sinusoïde
          if ((el.forme === "cercle" || el.forme === "spirale") && index === "R" && Array.isArray(el.params.centre)) {
            const r = Math.round(Math.hypot(u - el.params.centre[0], v - el.params.centre[1]) * 2) / 2;
            return reglerCercleSpirale(el, { rayon: r }, plateau);
          }
          if (el.forme === "sinusoide" && (index === "a" || index === "p")) {
            const params = { ...el.params };
            if (index === "a") params.amplitude = Math.round(amplitudeDepuisPosition(el.chemin, [u, v]) * 10) / 10;
            else params.periodes = periodesDepuisPosition(el.chemin, [u, v]);
            return recalculerChemin({ ...el, params });
          }
          if (el.forme === "courbe" && /^r\d+$/.test(index)) {
            const i = Number(index.slice(1)), { points_cles: k, ferme } = el.params;
            const r = rayonDepuisPosition(k, ferme, i, [u, v], 12 * mmParPixel);
            return r === null ? el : appliquerRayon(el, i, Math.round(r * 10) / 10);
          }
          return el;
        }
        const [bu, bv] = [borne(u, 0, plateau.largeur), borne(v, 0, plateau.profondeur)];
        if (el.forme === "courbe") {
          if (!el.params.points_cles[index]) return el;
          return modifierCourbe(sansModele(el), (k) => k.map((p, i) => (i === index ? { ...p, u: bu, v: bv } : p)));
        }
        if (el.forme !== "ligne" || !el.chemin[index]) return el;
        const chemin = el.chemin.map((p, i) => (i === index ? [bu, bv] : p));
        return { ...el, chemin, params: { ...el.params, longueur: longueurChemin(chemin) } };
      });
    },
    // ---- Courbes (points clés) : chaque opération ne fait rien sur un élément qui n'est pas une courbe.
    reglerPointCle(id, index, { rayon_mm } = {}) {
      remplacer(id, (el) => (!estCourbe(el) || !el.params.points_cles[index] || !Number.isFinite(rayon_mm) ? el
        : appliquerRayon(el, index, rayon_mm)));
    },
    // ---- Z variable : repères de hauteur (courbe : sur les points clés ; autres cordons : profil_h).
    marquerZ(id, ref, h_mm) {
      if (!Number.isFinite(h_mm)) return;
      const z = Math.round(borneHauteur(h_mm) * 100) / 100;
      remplacer(id, (el) => {
        if (el.type !== "cordon") return el;
        if (el.forme === "courbe") {
          if (!ref || !el.params.points_cles[ref.index]) return el;
          return { ...el, params: { ...el.params, points_cles: el.params.points_cles.map((k, i) => (i === ref.index ? { ...k, h_mm: z } : k)) } };
        }
        if (!ref || !Number.isFinite(ref.f)) return el;
        const f = borne(ref.f, 0, 1), reperes = (el.profil_h && el.profil_h.reperes) || [];
        const proche = reperes.findIndex(([g]) => Math.abs(g - f) <= 0.005);         // déjà un repère ici : on met à jour son Z
        const nouveaux = proche >= 0 ? reperes.map((r, i) => (i === proche ? [r[0], z] : r)) : [...reperes, [f, z]];
        return { ...el, profil_h: { reperes: nouveaux.sort((a, b) => a[0] - b[0]) } };
      });
    },
    effacerZ(id, ref) {
      remplacer(id, (el) => {
        if (el.type !== "cordon") return el;
        if (el.forme === "courbe") {
          if (!ref || !el.params.points_cles[ref.index]) return el;
          return { ...el, params: { ...el.params, points_cles: el.params.points_cles.map((k, i) => { if (i !== ref.index) return k; const { h_mm, ...reste } = k; return reste; }) } };
        }
        const reperes = ((el.profil_h && el.profil_h.reperes) || []).filter((_, i) => i !== (ref && ref.i));
        return { ...el, profil_h: reperes.length ? { reperes } : null };
      });
    },
    // « Clear heights » : tous les Z propres de l'élément retirés d'un coup (une étape d'annulation).
    effacerHauteurs(id) {
      remplacer(id, (el) => {
        if (el.type === "point") return el.hauteur_mm === null ? el : { ...el, hauteur_mm: null };
        if (estCourbe(el)) {
          if (!el.params.points_cles.some((k) => "h_mm" in k)) return el;
          return { ...el, params: { ...el.params, points_cles: el.params.points_cles.map(({ h_mm, ...k }) => k) } };
        }
        return el.profil_h ? { ...el, profil_h: null } : el;
      });
    },

    debutTrait(id, parametres) {
      const e = etat.elements[indexDe(id)];
      trait = null;
      if (!e || e.type !== "cordon") return;
      const p = borneesPinceau(parametres), L = longueurChemin(e.chemin);
      const base = reglagesEffectifs(e, etat.recette).debit_v;
      projet.debutGeste();
      const courant = e.profil || { type: "constant", debit_v: base };
      const peint = courant.type === "peinture" ? courant : creerPeinture(courant, L, base);
      trait = { id, avant: e.profil, p, L, derniereF: null, applique: false,
        pinceau: creerTrait(peint, { v: p.gomme ? peint.base_v : p.v, tailleMm: p.tailleMm, durete: p.durete, force: p.force }, L) };
    },
    poserTrait(id, u, v, mmParPixel = 0.5) {
      if (!trait || trait.id !== id) return;
      const e = etat.elements[indexDe(id)];
      if (!e) return;
      const pr = projeterSurChemin(e.chemin, u, v);
      if (pr.distanceMm > Math.max(trait.p.tailleMm / 2, 12 * mmParPixel)) { trait.derniereF = null; return; }   // hors cordon : trait interrompu
      const pas = Math.max(trait.p.tailleMm / 4, 0.5) / Math.max(trait.L, 1e-9);
      const fs = [];
      if (trait.derniereF === null) fs.push(pr.f);
      else {
        const n = Math.max(1, Math.ceil(Math.abs(pr.f - trait.derniereF) / pas));
        for (let k = 1; k <= n; k++) fs.push(trait.derniereF + ((pr.f - trait.derniereF) * k) / n);
      }
      let profil = null;
      for (const f of fs) profil = trait.pinceau.poser(f);
      trait.derniereF = pr.f; trait.applique = true;
      remplacer(id, (el) => ({ ...el, profil }));
    },
    finTrait() { trait = null; projet.finGeste(); },
    insererPointCle(id, index) {
      remplacer(id, (el) => {
        if (!estCourbe(el)) return el;
        const k = el.params.points_cles, n = k.length, suivant = el.params.ferme ? (index + 1) % n : index + 1;
        if (!k[index] || !k[suivant]) return el;
        const milieu = { u: (k[index].u + k[suivant].u) / 2, v: (k[index].v + k[suivant].v) / 2, rayon_mm: 0 };
        return modifierCourbe(sansModele(el), (liste) => [...liste.slice(0, index + 1), milieu, ...liste.slice(index + 1)]);
      });
    },
    supprimerPointCle(id, index) {
      remplacer(id, (el) => (!estCourbe(el) || el.params.points_cles.length <= 2 || !el.params.points_cles[index] ? el
        : modifierCourbe(sansModele(el), (k) => k.filter((_, i) => i !== index), el.params.points_cles.length - 1 < 3 ? false : undefined)));
    },
    fermerCourbe(id, ferme) {
      remplacer(id, (el) => (!estCourbe(el) || (ferme && el.params.points_cles.length < 3) ? el : modifierCourbe(el, (k) => k, !!ferme)));
    },
    // Cercle / spirale : rayon (mm, au moins 1, le tracé reste dans le plateau) et tours de la spirale (0,5 à 20, pas de 0,5).
    reglerForme(id, reglages, plateau = null) {
      remplacer(id, (el) => (el.type === "cordon" && (el.forme === "cercle" || el.forme === "spirale") && el.params && Array.isArray(el.params.centre)
        ? reglerCercleSpirale(el, reglages, plateau) : el));
    },
    // ---- Pièce posée sur le plateau (une seule). Changer sa pose annule la hauteur enregistrée et emporte les éléments
    // posés dessus. La liste est gardée tant que seuls des déplacements de la pièce touchent au dessin (glisser, valeurs
    // saisies une à une) : on n'emporte pas ce que la pièce recouvre en route.
    poserPiece(piece) { if (pieceValide(piece)) changer({ piece: structuredClone(piece) }); },
    retirerPiece() { if (etat.piece) changer({ piece: null }); },
    reglerPose({ u, v, angle_deg } = {}, plateau = null) {
      if (!etat.piece) return;
      const pose = { ...etat.piece.pose };
      if (Number.isFinite(u)) pose.u = plateau ? borne(u, 0, plateau.largeur) : u;
      if (Number.isFinite(v)) pose.v = plateau ? borne(v, 0, plateau.profondeur) : v;
      if (Number.isFinite(angle_deg)) pose.angle_deg = angle_deg % 360;
      if (!["u", "v", "angle_deg"].some((k) => pose[k] !== etat.piece.pose[k])) return;
      const ids = suiveurs && suiveurs.elements === etat.elements && suiveurs.piece === etat.piece.id ? suiveurs.ids
        : new Set(etat.elements.filter((e) => elementSurPiece(e, etat.piece)).map((e) => e.id));
      const avant = etat.piece.pose;
      const elements = ids.size ? etat.elements.map((e) => (ids.has(e.id) ? suivrePiece(e, avant, pose) : e)) : etat.elements;
      suiveurs = { piece: etat.piece.id, elements, ids };
      changer({ piece: { ...etat.piece, pose, z0: null, verifiee: false }, elements });
    },
    // « Check position with robot » mené au bout : la pièce réelle est à la position du dessin (hors historique).
    marquerPieceVerifiee() { if (etat.piece) changer({ piece: { ...etat.piece, verifiee: true } }, { historique: false }); },
    reglerMarge(marge) { if (etat.piece && Number.isFinite(marge)) changer({ piece: { ...etat.piece, marge: borne(marge, 1, 50) } }); },
    confirmerHauteur(z0, aiguille = null) { if (etat.piece && Number.isFinite(z0) && z0 >= 0) changer({ piece: { ...etat.piece, z0: Math.round(z0 * 100) / 100, aiguille } }); },
    // Une hauteur ne vaut que pour l'aiguille (empreinte) avec laquelle elle a été enregistrée.
    verifierAiguille(empreinte) {
      if (etat.piece && etat.piece.z0 !== null && etat.piece.aiguille !== empreinte) changer({ piece: { ...etat.piece, z0: null } }, { historique: false });
    },
    reglerSinusoide(id, { amplitude, periodes } = {}) {
      remplacer(id, (el) => {
        if (el.type !== "cordon" || el.forme !== "sinusoide") return el;
        const params = { ...el.params };
        if (Number.isFinite(amplitude)) params.amplitude = borne(amplitude, 0, 100);
        if (Number.isFinite(periodes)) params.periodes = borne(Math.round(periodes), 1, 50);
        return recalculerChemin({ ...el, params });
      });
    },

    modifierElement(id, patch) { remplacer(id, (el) => appliquer(BORNES_ELEMENT, patch, el)); },
    // Remplissage d'une forme fermée : `null` le retire, sinon fusion avec l'existant (ou les valeurs par défaut), bornée.
    modifierRemplissage(id, patch) {
      remplacer(id, (el) => (!estFerme(el) ? el
        : { ...el, remplissage: patch === null ? null : normaliserRemplissage({ ...(el.remplissage || REMPLISSAGE_DEFAUT), ...patch }) }));
    },
    // Fill / No fill sur la sélection : formes fermées seulement, une seule étape d'annulation ; renvoie le nombre de formes changées.
    remplirSelection(actif) {
      const ids = new Set(projet.selectionnes());
      let n = 0;
      const elements = etat.elements.map((el) => {
        if (!ids.has(el.id) || !estFerme(el) || !!el.remplissage === actif) return el;
        n++;
        return { ...el, remplissage: actif ? { ...REMPLISSAGE_DEFAUT } : null };
      });
      if (n) changer({ elements });
      return n;
    },
    // { historique: false } : mise à jour automatique (Z repris du Bench, recette initiale) que Ctrl+Z ne doit pas défaire.
    modifierRecette(patch, options = {}) {
      const recette = appliquer(BORNES_RECETTE, patch, etat.recette);
      if (options.historique === false) for (const k of Object.keys(patch)) { if (k in BORNES_RECETTE) recetteAuto[k] = recette[k]; }
      else for (const k of Object.keys(patch)) delete recetteAuto[k];             // l'opérateur reprend la main sur ce champ
      changer({ recette }, options);
    },

    resumes() {
      return etat.elements.map((e, i) => {
        const resume = resumeElement(e, etat.recette, etat.elements);
        return {
          id: e.id, numero: i + 1, type: e.type, titre: e.type === "point" ? "Dot" : "Bead",
          detail: e.type === "point" ? resume.replace(/^Dot · /, "") : resume,
          duree_s: dureeElement(e, etat.recette, etat.elements),
        };
      });
    },
    totaux: () => ({ nb: etat.elements.length, duree_s: dureeTotale(etat.elements, etat.recette) }),
  };
  return projet;
}

let courant = null;
export function projetCourant(recette) {
  if (!courant) {
    courant = creerProjet(recette);
    courant.restaure = restaurer(courant);       // rechargement de la page : le projet revient de la mémoire locale
  }
  return courant;
}
export const projetExiste = () => courant !== null;
export function oublierProjetCourant() { courant = null; }
