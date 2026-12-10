// Exécution d'un dessin : requête envoyée au serveur (POST /api/execution) et état des boutons. Logique pure.
import { longueurChemin, reglagesEffectifs } from "./modele.js";
import { parcoursRemplissage } from "./remplissage.js";
import { tensionA } from "./profils.js";
import { borner } from "../manuel/debit.js";
import { hauteursParPoint, reperesZ, zA } from "./hauteur.js";
import { trajetRecouvrement } from "./recouvrement.js";

// Tension (V) à chaque point d'un cordon : profil de débit évalué à la fraction de la distance parcourue.
function tensionsDuCordon(e, recette) {
  const profil = e.profil || { type: "constant", debit_v: reglagesEffectifs(e, recette).debit_v };
  const total = longueurChemin(e.chemin);
  let cumul = 0;
  return e.chemin.map(([u, v], i) => {
    if (i > 0) cumul += Math.hypot(u - e.chemin[i - 1][0], v - e.chemin[i - 1][1]);
    return borner(tensionA(profil, total > 0 ? cumul / total : 0, total));
  });
}

// Contour d'un cordon tel qu'il part au robot. Forme fermée : trajet déroulé (recouvrement de jonction) ; débit et hauteur
// sont lus au même endroit du tracé d'origine, puis le débit est multiplié par la rampe.
function contourEnvoye(e, recette) {
  const t = trajetRecouvrement(e, recette);
  if (!t) return { points: e.chemin.map((p) => [...p]), tensions: tensionsDuCordon(e, recette), hauteurs: hauteursParPoint(e, recette) };
  const r = reglagesEffectifs(e, recette), total = longueurChemin(e.chemin), reperes = reperesZ(e);
  const profil = e.profil || { type: "constant", debit_v: r.debit_v };
  const f = t.abscisses.map((a) => (total > 0 ? Math.min(1, (a * t.tourMm) / total) : 0));
  return { points: t.points, tensions: f.map((x, i) => borner(tensionA(profil, x, total)) * t.poids[i]),
    hauteurs: reperes.length ? f.map((x) => zA(reperes, x, r.hauteur_mm)) : null };
}

const pieceEnvoyee = ({ id, nom, pose }) => ({ id, nom, pose: { ...pose } });

// Surface sous la pointe pour les routes « aller-à » et « hauteur de la pointe » : la pièce STL, sinon l'épaisseur.
export const surfaceEnvoyee = ({ recette, piece }) => (piece ? { piece: pieceEnvoyee(piece) } : { epaisseur_mm: recette.epaisseur_mm || 0 });

// Ce qui fait bouger et doser : un essai à blanc ne vaut que pour la même signature (le serveur le vérifie aussi). Les hauteurs
// en font partie : le serveur calcule les Z à partir d'elles.
export function signatureProjet(etatProjet) {
  const { elements, piece, hauteur_deplacement_mm, epaisseur_mm } = construireRequete(etatProjet, { sansDosage: false });
  return JSON.stringify({ elements, piece, hauteur_deplacement_mm, epaisseur_mm });
}

export function construireRequete(etatProjet, { sansDosage, recetteId = null, recetteVersion = null }) {
  const { recette, elements } = etatProjet;
  return {
    // `numero` : numéro de la forme dans la liste (une forme remplie part en plusieurs cordons : contour puis passes exactes,
    // au débit de base et à la hauteur de la forme, constants).
    elements: elements.flatMap((e, i) => {
      const numero = i + 1, r = reglagesEffectifs(e, recette);
      if (e.type === "point") return [{ type: "point", x: e.x, y: e.y, duree_s: r.duree_s, debit_v: r.debit_v, hauteur_mm: r.hauteur_mm, numero }];
      const c = contourEnvoye(e, recette);              // hauteur variable : une clé hauteurs_mm seulement s'il y a des repères
      const contour = { type: "cordon", points: c.points, tensions: c.tensions, vitesse_mm_s: r.vitesse_mm_s, hauteur_mm: r.hauteur_mm,
        ...(c.hauteurs ? { hauteurs_mm: c.hauteurs } : {}), numero };
      const { passes } = parcoursRemplissage(e, elements);
      if (!passes.length) return [contour];
      const debit = borner(r.debit_v);
      const sorties = passes.map((pts) => ({ type: "cordon", points: pts.map((p) => [...p]), tensions: pts.map(() => debit),
        vitesse_mm_s: r.vitesse_mm_s, hauteur_mm: r.hauteur_mm, chemin_exact: true, numero }));
      return e.remplissage.contour ? [contour, ...sorties] : sorties;
    }),
    hauteur_deplacement_mm: recette.hauteur_deplacement_mm,
    epaisseur_mm: etatProjet.piece ? 0 : (recette.epaisseur_mm || 0),     // une pièce STL prime sur l'épaisseur
    pre_dosage_s: recette.pre_dosage_s,
    sans_dosage: !!sansDosage,
    ...(recetteId ? { recette_id: recetteId, recette_version: recetteVersion } : {}),
    ...(etatProjet.piece ? { piece: pieceEnvoyee(etatProjet.piece) } : {}),
  };
}

// Raison d'un lancement impossible à montrer en clair dans la barre (l'infobulle seule passait inaperçue : 2026-12-08), avec un
// lien vers l'écran du Banc qui la lève. null quand il n'y a rien à dire (rien à lancer, case à cocher, exécution en cours).
export function alerteLancer(raison) {
  if (!raison || raison === "Nothing to run" || raison === "Run in progress" || raison.startsWith("Tick ")) return null;
  if (/Calibration/.test(raison)) return { texte: raison, lien: "#/banc/calibration", libelleLien: "Calibrate" };
  if (/Start-up/.test(raison)) return { texte: raison, lien: "#/banc/miseenroute", libelleLien: "Start-up" };
  return { texte: raison, lien: null, libelleLien: null };
}

// Lancer et Essai à blanc déplacent le robot : mêmes conditions (le serveur exige aussi le doseur, même à blanc).
export function etatBoutons({ etatServeur, nbElements, zoneDegagee, enCours, calibre, zeroManquant = false, ancienZ = false, essaiRequis = false }) {
  const raison = (() => {
    if (enCours) return "Run in progress";
    if (!etatServeur) return "Server unreachable";
    if (!etatServeur.robot.connecte) return "Robot not connected (Bench screen, Start-up)";
    if (etatServeur.robot.execution) return "Robot action in progress (going home, initialisation…): wait for it to finish";
    if (!etatServeur.robot.arme) return "Robot not armed (Bench screen, Start-up)";
    if (!etatServeur.doseur.connecte) return "Dispenser not connected (Bench screen, Start-up)";
    if (etatServeur.doseur.defaut) return "Dispenser fault: acknowledge it (Manual screen)";
    if (!calibre) return "Table not calibrated (Bench screen, Calibration)";
    if (nbElements < 1) return "Nothing to run";
    if (zeroManquant) return "Measure the table zero first (Bench › Calibration)";
    if (ancienZ) return "Old absolute heights: measure the table zero (Bench › Calibration) to convert them";
    if (!zoneDegagee) return "Tick “area clear, hand on the emergency stop”";
    return null;
  })();
  const etat = { actif: raison === null, raison: raison || "" };
  const dosage = raison === null && essaiRequis ? { actif: false, raison: "Run a successful dry run first" } : { ...etat };
  return { lancer: dosage, essai: { ...etat } };
}

// Lancer en deux temps : si le dessin a changé entre les deux appuis (le prospect a tracé pendant ce temps), on annule.
export function suiteAppuiLancer({ armee, instantaneArme, instantane }) {
  if (!armee) return "armer";
  return instantane === instantaneArme ? "confirmer" : "annuler";
}

const NOMS = { cordon: "Bead", point: "Dot" };
// `numeros` (numerosEnvoyes) : numéro de la forme de chaque cordon envoyé ; on affiche celui de la forme, pas celui d'une passe.
export function libelleProgression({ index, total, kind }, numeros = null) {
  const n = numeros && numeros.length ? numeros[Math.min(index, numeros.length - 1)] : index + 1;
  const t = numeros && numeros.length ? numeros[numeros.length - 1] : total;
  return `Element ${n} / ${t} · ${NOMS[kind] || kind}`;
}

export const numerosEnvoyes = (etatProjet) => construireRequete(etatProjet, { sansDosage: true }).elements.map((e) => e.numero);
