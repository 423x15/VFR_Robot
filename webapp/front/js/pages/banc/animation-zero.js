// Petite animation 3D de la calibration : l'aiguille descend toucher le plateau à chacun des trois coins, l'un après l'autre
// (ou seulement au coin en cours de relevé). Même vue que l'Atelier (atelier/vue-piece.js). Rien ne bouge en vrai.
import { profilAiguille } from "../atelier/aiguille3d.js";
import { phaseAnimation } from "./animation-zero-pure.js";

export function monterAnimationZero(conteneur, { appeler, getDimensions }) {
  let vue = null, profil = null, boucle = 0, demonte = false, seul = null, debut = performance.now(), cleCoins = "";
  const coins = () => { const { largeur: L, profondeur: P } = getDimensions(); return [["arriere_gauche", 0, 0], ["arriere_droit", L, 0], ["avant_gauche", 0, P]]; };
  const poser = (u, v, h) => [u, -v, h];

  function image(maintenant) {
    if (demonte || !vue) return;
    const liste = coins().filter(([nom]) => !seul || nom === seul);
    const ph = phaseAnimation((maintenant - debut) / 1000, liste.length);
    const [nom, u, v] = liste[ph.coin];
    const cle = `${nom}|${seul}`;
    if (cle !== cleCoins) {                                  // repères des coins : le coin visé en couleur, les autres en gris
      cleCoins = cle;
      vue.cordons(coins().map(([n, cu, cv]) => ({ troncon: 0, type: "dwell", points: [poser(cu, cv, 0)], couleurs: [n === nom ? "#1f6feb" : "#9aa4b2"] })));
    }
    vue.aiguille(profil, poser(u, v, ph.hauteur), false);
    boucle = requestAnimationFrame(image);
  }

  (async () => {
    try {
      const [module, a] = await Promise.all([import("../atelier/vue-piece.js"), appeler("/api/aiguille")]);
      if (demonte) return;
      const { largeur, profondeur } = getDimensions();
      profil = profilAiguille(a.aiguille, 25).map(([r, z]) => [r * 4, z * 4]);   // illustration : aiguille 4 × plus grande que nature
      vue = module.monterVuePiece(conteneur, { plateau: { largeur, profondeur, vers3d: poser } });
      boucle = requestAnimationFrame(image);
    } catch (_) { if (!demonte) conteneur.hidden = true; }      // sans WebGL : le texte suffit
  })();

  return {
    // coin en cours de relevé (null = les trois en boucle)
    montrerCoin(nom) { seul = nom; debut = performance.now(); },
    demonter() { demonte = true; cancelAnimationFrame(boucle); if (vue) vue.demonter(); },
  };
}
