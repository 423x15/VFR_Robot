// Exécution d'un dessin : requête envoyée au serveur (POST /api/execution) et état des boutons. Logique pure.
import { longueurChemin, reglagesEffectifs } from "./modele.js";
import { tensionA } from "./profils.js";
import { borner } from "../manuel/debit.js";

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

export function construireRequete(etatProjet, { sansDosage, recetteId = null, recetteVersion = null }) {
  const { recette, elements } = etatProjet;
  return {
    elements: elements.map((e) => {
      const r = reglagesEffectifs(e, recette);
      if (e.type === "point") return { type: "point", x: e.x, y: e.y, duree_s: r.duree_s, debit_v: r.debit_v, z_depot_mm: r.z_depot_mm };
      return { type: "cordon", points: e.chemin.map((p) => [...p]), tensions: tensionsDuCordon(e, recette), vitesse_mm_s: r.vitesse_mm_s, z_depot_mm: r.z_depot_mm };
    }),
    z_deplacement_mm: recette.z_deplacement_mm,
    sans_dosage: !!sansDosage,
    ...(recetteId ? { recette_id: recetteId, recette_version: recetteVersion } : {}),
  };
}

// Lancer et Essai à blanc déplacent le robot : mêmes conditions (le serveur exige aussi le doseur, même à blanc).
export function etatBoutons({ etatServeur, nbElements, zoneDegagee, enCours, calibre }) {
  const raison = (() => {
    if (enCours) return "Exécution en cours";
    if (!etatServeur) return "Serveur injoignable";
    if (!etatServeur.robot.connecte) return "Robot non connecté (écran Banc, Mise en route)";
    if (etatServeur.robot.execution) return "Action robot en cours (retour au départ, initialisation…) : attendre sa fin";
    if (!etatServeur.robot.arme) return "Robot non armé (écran Banc, Mise en route)";
    if (!etatServeur.doseur.connecte) return "Doseur non connecté (écran Banc, Mise en route)";
    if (etatServeur.doseur.defaut) return "Défaut doseur : l'acquitter (écran Manuel)";
    if (!calibre) return "Plateau non calibré (écran Banc, Calibration)";
    if (nbElements < 1) return "Aucun élément à exécuter";
    if (!zoneDegagee) return "Cocher la case « zone dégagée, main sur l'arrêt d'urgence »";
    return null;
  })();
  const etat = { actif: raison === null, raison: raison || "" };
  return { lancer: { ...etat }, essai: { ...etat } };
}

// Lancer en deux temps : si le dessin a changé entre les deux appuis (le prospect a tracé pendant ce temps), on annule.
export function suiteAppuiLancer({ armee, instantaneArme, instantane }) {
  if (!armee) return "armer";
  return instantane === instantaneArme ? "confirmer" : "annuler";
}

const NOMS = { cordon: "Cordon", point: "Point" };
export function libelleProgression({ index, total, kind }) {
  return `Élément ${index + 1} / ${total} · ${NOMS[kind] || kind}`;
}
