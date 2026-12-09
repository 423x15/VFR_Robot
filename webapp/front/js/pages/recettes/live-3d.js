// Vue Live en 3D, pour une recette avec une pièce : la pièce se construit forme par forme (étapes gardées par le serveur
// MCP), puis les cordons se posent dessus. Lecture seule.
import { centreMaillage, plateauVers3d } from "../atelier/piece.js";
import { cheminsLive, cordonsLive, construction } from "./live-modele.js";

const IMAGE_MS = 33;
const REESSAI_MS = 3000;
// refus qui passera : robot en train de tracer (409), serveur injoignable
const passager = (e) => e?.statut === 409 || e?.code === "reseau";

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
    } catch { /* refusé (tracé en cours sur le robot…) : la vue reste, le prochain changement redemande les cordons */ }
  }

  function construire(id, etapes, sommets) {
    enConstruction = true;
    const haut = Math.max(...sommets.map((p) => p[2])) - centre.zmin, debut = performance.now();
    let montree;
    const image = () => {
      const c = construction(performance.now() - debut, etapes.length);
      if (c.etape !== montree) {
        montree = c.etape;
        if (c.etape === null) vue.etape(null); else vue.etape(etapes[c.etape].sommets, etapes[c.etape].triangles);
      }
      vue.couper(c.montee < 1 ? centre.zmin + c.montee * haut : null);
      if (!c.fini) { minuteur = setTimeout(image, IMAGE_MS); return; }
      enConstruction = false; rejouees.add(id); cordons();
    };
    image();
  }

  async function ouvrir() {
    fermer();
    const g = ++ouverture, id = recette.piece.id;
    try {
      const [module, maillage, { etapes }] = await Promise.all([import("../atelier/vue-piece.js"),
        appeler(`/api/piece/${id}`),
        // sans les étapes (serveur pas encore redémarré…), la pièce finie monte quand même à l'écran
        appeler(`/api/piece/${id}/etapes`).catch(() => ({ etapes: [] }))]);
      if (demonte || g !== ouverture) return;
      centre = centreMaillage(maillage.sommets);
      const { largeur, profondeur } = getPlateau();
      vue = module.monterVuePiece(conteneur, { sommets: maillage.sommets, triangles: maillage.triangles,
        plateau: { largeur, profondeur, vers3d: poser } });
      if (rejouees.has(id)) cordons();
      else construire(id, etapes, maillage.sommets);
    } catch (e) {
      if (demonte || g !== ouverture) return;
      if (passager(e)) minuteur = setTimeout(ouvrir, REESSAI_MS);
      else onEchec();
    }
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
