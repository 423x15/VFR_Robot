// Vignette 3D d'une recette qui a une pièce : la pièce et ses cordons, photographiés une fois (une image par carte : le
// navigateur ne tient pas une scène 3D par carte).
import { centreMaillage, plateauVers3d } from "../atelier/piece.js";
import { cheminsLive } from "./live-modele.js";

const PAS_MM = 1.5;                       // les tracés sont découpés pour suivre le relief
const LARGEUR_PX = 320, HAUTEUR_PX = 200;
const COULEUR = "#14a06f";

// Hauteur (repère du STL) du dessus de la pièce à la verticale de (x, y), ou null hors de la pièce.
export function hauteurSurface({ sommets, triangles }, x, y) {
  let haut = null;
  for (const [i, j, k] of triangles) {
    const a = sommets[i], b = sommets[j], c = sommets[k];
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-9) continue;                                   // triangle vertical
    const p = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
    const q = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
    if (p < -1e-9 || q < -1e-9 || p + q > 1 + 1e-9) continue;
    const z = p * a[2] + q * b[2] + (1 - p - q) * c[2];
    if (haut === null || z > haut) haut = z;
  }
  return haut;
}

function decouper(chemin) {
  const sortie = [chemin[0]];
  for (let i = 1; i < chemin.length; i++) {
    const [a, b] = [chemin[i - 1], chemin[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / PAS_MM));
    for (let k = 1; k <= n; k++) sortie.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return sortie;
}

// Chemins dosés (repère plateau) posés sur la pièce, au format de la vue 3D ; hors de la pièce, sur le plateau.
export function cordonsVignette(elements, pose, maillage) {
  const centre = centreMaillage(maillage.sommets);
  return cheminsLive(elements).map(({ chemin }, i) => {
    const points = decouper(chemin).map(([u, v]) => {
      const [x, y] = plateauVers3d(u, v, 0, pose, centre);
      return [x, y, hauteurSurface(maillage, x, y) ?? centre.zmin];
    });
    return { troncon: i, type: points.length < 2 ? "dwell" : "dose", points, couleurs: points.map(() => COULEUR) };
  });
}

// `prendre(recette) -> Promise<url>`. Une photo à la fois, gardée par version de recette ; un échec (robot en train de
// tracer, pas de 3D…) rend null et sera retenté au prochain affichage.
export function creerVignettes(prendre) {
  const gardees = new Map();
  let file = Promise.resolve();
  return (recette) => {
    const cle = JSON.stringify([recette.id, recette.modifie]);
    if (!gardees.has(cle)) {
      const photo = file.then(() => prendre(recette)).catch(() => { gardees.delete(cle); return null; });
      file = photo;
      gardees.set(cle, photo);
    }
    return gardees.get(cle);
  };
}

export async function photographier(recette, appeler) {
  const [{ monterVuePiece }, maillage] = await Promise.all([import("../atelier/vue-piece.js"), appeler(`/api/piece/${recette.piece.id}`)]);
  const hors = document.createElement("div");
  hors.style.cssText = `position:fixed;left:-10000px;top:0;width:${LARGEUR_PX}px;height:${HAUTEUR_PX}px`;
  document.body.append(hors);
  let vue = null;
  try {
    vue = monterVuePiece(hors, { sommets: maillage.sommets, triangles: maillage.triangles });
    vue.cordons(cordonsVignette(recette.elements, recette.piece.pose, maillage));
    return vue.photo();
  } finally {
    if (vue) vue.demonter();
    hors.remove();
  }
}
