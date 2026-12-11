// Mode démo de l'Atelier : logique pure (instantané du projet, règles d'entrée/sortie, appui long).
// Le prospect dessine sur un projet vide ; à la sortie, le dessin d'avant la démo revient tel quel.

export const DUREE_APPUI_LONG_MS = 2000;

export function creerDemo(projet) {
  let actif = false, avant = null;
  return {
    actif: () => actif,
    peutSauvegarder: () => !actif,        // la mémoire locale n'enregistre jamais un dessin de démo
    entrer() {
      const { recette, elements, piece, image_fond } = projet.etat();
      const source = projet.source();
      avant = { id: source ? source.id : null, version: source ? source.version : null,
        instantane: source ? source.instantane : null, recette, elements, piece, image_fond };
      actif = true;
      projet.nouveau(recette);
    },
    sortir() {
      actif = false;                      // avant la restauration : l'abonné de sauvegarde doit enregistrer l'état restauré
      if (avant) projet.charger(avant);
      avant = null;
    },
  };
}

const refus = (enCours) => (enCours ? { ok: false, raison: "Run in progress" } : { ok: true, raison: "" });
export const peutEntrer = ({ enCours, aUnePiece = false }) => (!enCours && aUnePiece
  ? { ok: false, raison: "Remove the part first: demo mode draws as if the table were bare" } : refus(enCours));
export const peutQuitter = ({ enCours }) => refus(enCours);

// Appui long : `debut()` arme, `fin()` annule, `onValide` n'est appelé qu'une fois l'échéance atteinte.
// `peutValider` est revérifié à l'échéance : une sortie devenue interdite pendant l'appui (exécution démarrée) n'aboutit pas.
export function creerAppuiLong({ duree = DUREE_APPUI_LONG_MS, planifier = setTimeout, annuler = clearTimeout, peutValider = () => true, onValide }) {
  let minuteur = null;
  return {
    enCours: () => minuteur !== null,
    debut() {
      if (minuteur !== null) return;
      minuteur = planifier(() => { minuteur = null; if (peutValider()) onValide(); }, duree);
    },
    fin() { if (minuteur !== null) { annuler(minuteur); minuteur = null; } },
  };
}
