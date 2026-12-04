// Exécution d'un dessin : requête envoyée au serveur (POST /api/execution) et état des boutons. Logique pure.
import { longueurChemin, reglagesEffectifs } from "./modele.js";
import { tensionA } from "./profils.js";
import { borner } from "../manuel/debit.js";
import { zParPoint } from "./hauteur.js";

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

const pieceEnvoyee = ({ id, nom, pose, z0, marge, aiguille = null }) => ({ id, nom, pose: { ...pose }, z0, marge, aiguille });

// Ce qui fait bouger et doser : un essai à blanc ne vaut que pour la même signature (le serveur le vérifie aussi).
export function signatureProjet(etatProjet) {
  const { elements, piece } = construireRequete(etatProjet, { sansDosage: false });
  return JSON.stringify({ elements: elements.map(({ z_depot_mm, z_mm, ...e }) => e), piece });
}

export function construireRequete(etatProjet, { sansDosage, recetteId = null, recetteVersion = null }) {
  const { recette, elements } = etatProjet;
  return {
    elements: elements.map((e) => {
      const r = reglagesEffectifs(e, recette);
      if (e.type === "point") return { type: "point", x: e.x, y: e.y, duree_s: r.duree_s, debit_v: r.debit_v, z_depot_mm: r.z_depot_mm };
      const z = zParPoint(e, recette);                  // Z variable : une clé z_mm seulement s'il y a des repères
      return { type: "cordon", points: e.chemin.map((p) => [...p]), tensions: tensionsDuCordon(e, recette), vitesse_mm_s: r.vitesse_mm_s, z_depot_mm: r.z_depot_mm,
        ...(z ? { z_mm: z } : {}) };
    }),
    z_deplacement_mm: recette.z_deplacement_mm,
    pre_dosage_s: recette.pre_dosage_s,
    sans_dosage: !!sansDosage,
    ...(recetteId ? { recette_id: recetteId, recette_version: recetteVersion } : {}),
    ...(etatProjet.piece ? { piece: pieceEnvoyee(etatProjet.piece) } : {}),
  };
}

// Lancer et Essai à blanc déplacent le robot : mêmes conditions (le serveur exige aussi le doseur, même à blanc).
export function etatBoutons({ etatServeur, nbElements, zoneDegagee, enCours, calibre, hauteurManquante = false, essaiRequis = false }) {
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
    if (hauteurManquante) return "Set the part height first";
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
export function libelleProgression({ index, total, kind }) {
  return `Element ${index + 1} / ${total} · ${NOMS[kind] || kind}`;
}
