// Vue Live en 3D, pour une recette avec une pièce : la pièce se construit forme par forme (étapes gardées par le serveur
// MCP), puis les cordons se posent dessus. Lecture seule.
import { centreMaillage, plateauVers3d } from "../atelier/piece.js";
import { cheminsLive, cordonsLive } from "./live-modele.js";

const ETAPE_MS = 700;

export function monterLive3d(conteneur, { appeler, getPlateau, onEchec }) {
  let vue = null, cle = null, recette = null, idNouveau = null, centre = null, enConstruction = false;
  let demonte = false, minuteur = null, ouverture = 0, demande = 0;
  const rejouees = new Set();                      // pièces déjà construites à l'écran : pas deux fois la même animation

  function fermer() {
    clearTimeout(minuteur); enConstruction = false;
    if (vue) { vue.demonter(); vue = null; }
  }
  const poser = (u, v, h) => plateauVers3d(u, v, h, recette.piece.pose, centre);

  async function cordons() {
    if (!vue || enConstruction) return;
    const n = ++demande, g = ouverture, chemins = cheminsLive(recette.elements);
    if (!chemins.length) { vue.cordons([]); return; }
    try {
      const r = await appeler(`/api/piece/${recette.piece.id}/apercu`, { methode: "POST",
        corps: { pose: recette.piece.pose, chemins: chemins.map((c) => c.chemin), hauteur_mm: 0 } });
      if (!demonte && g === ouverture && n === demande) vue.cordons(cordonsLive(chemins, r.chemins, idNouveau, poser));
    } catch { cle = null; }                        // refusé (tracé en cours sur le robot…) : on réessaiera au prochain changement
  }

  function construire(etapes) {
    enConstruction = true;
    let k = 0;
    const suivante = () => {
      if (k < etapes.length - 1) { vue.etape(etapes[k].sommets, etapes[k].triangles); k++; minuteur = setTimeout(suivante, ETAPE_MS); return; }
      vue.etape(null); enConstruction = false; cordons();
    };
    suivante();
  }

  async function ouvrir() {
    fermer();
    const g = ++ouverture, id = recette.piece.id;
    try {
      const [module, maillage, { etapes }] = await Promise.all([import("../atelier/vue-piece.js"),
        appeler(`/api/piece/${id}`), appeler(`/api/piece/${id}/etapes`)]);
      if (demonte || g !== ouverture) return;
      centre = centreMaillage(maillage.sommets);
      const { largeur, profondeur } = getPlateau();
      vue = module.monterVuePiece(conteneur, { sommets: maillage.sommets, triangles: maillage.triangles,
        plateau: { largeur, profondeur, vers3d: poser } });
      if (rejouees.has(id) || etapes.length < 2) cordons();
      else { rejouees.add(id); construire(etapes); }
    } catch { if (!demonte && g === ouverture) onEchec(); }
  }

  return {
    montrer(lue, nouveau) {
      recette = lue; idNouveau = nouveau;
      const voulue = JSON.stringify([lue.piece.id, lue.piece.pose]);
      if (voulue !== cle) { cle = voulue; ouvrir(); } else cordons();
    },
    fermer() { ouverture++; cle = null; fermer(); },
    demonter() { demonte = true; fermer(); },
  };
}
