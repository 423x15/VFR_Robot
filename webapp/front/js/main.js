// Démarrage : thème, store d'état, barre du haut, routeur.
import { themeInitial, appliquerTheme, basculer } from "../public/theme.js";
import { routeDepuisHash, hashPour, navigationBloquee } from "./router.js";
import { gardeActive } from "./garde.js";
import { appeler as appelerBrut, ErreurApi } from "./api.js";
import { creerStore } from "./etat.js";
import { monterBarre, estToucheArret } from "./topbar.js";

const PAGES = {
  atelier: () => import("./pages/atelier.js"),
  manuel: () => import("./pages/manuel.js"),
  recettes: () => import("./pages/recettes.js"),
  banc: () => import("./pages/banc/index.js"),
};

// Session perdue (PIN) : retour à la page de code d'accès.
async function appeler(url, options) {
  try {
    return await appelerBrut(url, options);
  } catch (e) {
    if (e instanceof ErreurApi && e.code === "acces") location.href = "/app/public/login.html";
    throw e;
  }
}

appliquerTheme(themeInitial());
const theme = { basculer: () => appliquerTheme(basculer(document.documentElement.dataset.theme)) };
const store = creerStore(appeler);
const barre = monterBarre(document.getElementById("barre"), { store, appeler, theme });

// Échap = ARRÊT sur toutes les pages, quel que soit l'élément qui a le focus.
window.addEventListener("keydown", (e) => { if (estToucheArret(e) && !e.repeat) barre.declencherArret(); });

const conteneur = document.getElementById("page");
let demonter = () => {};
let sequence = 0;

async function afficher() {
  const route = routeDepuisHash(location.hash);
  if (navigationBloquee(route, gardeActive())) { history.replaceState(null, "", hashPour("atelier")); return; }   // démo : on reste sur l'Atelier
  const { page, sous } = route;
  const moi = ++sequence;
  barre.marquerPage(page);
  const module = await PAGES[page]();
  if (moi !== sequence) return;           // une navigation plus récente a pris le relais
  demonter();
  demonter = module.monter(conteneur, { store, appeler, sous }) || (() => {});
}

window.addEventListener("hashchange", afficher);
store.demarrer();
afficher();
