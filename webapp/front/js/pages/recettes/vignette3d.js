// Vignette 3D d'une recette qui a une pièce : la pièce et ses cordons, photographiés une fois (une image par carte : le
// navigateur ne tient pas une scène 3D par carte).
import { centreMaillage, plateauVers3d } from "../atelier/piece.js";
import { cheminsLive } from "./live-modele.js";

const PAS_MM = 1.5;                       // les tracés sont découpés pour suivre le relief
const LARGEUR_PX = 320, HAUTEUR_PX = 200;
const COULEUR = "#14a06f";

// `(x, y) -> z` : hauteur (repère du STL) du dessus de la pièce à la verticale du point, ou null hors de la pièce. Les
// triangles sont rangés dans une grille : un gros STL ne doit pas figer la page (le bouton STOP en dépend).
export function indexerSurface({ sommets, triangles }) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of sommets) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const n = Math.max(1, Math.min(100, Math.ceil(Math.sqrt(triangles.length / 2))));
  const pasX = (x1 - x0) / n || 1, pasY = (y1 - y0) / n || 1;
  const colonne = (x) => Math.max(0, Math.min(n - 1, Math.floor((x - x0) / pasX)));
  const rang = (y) => Math.max(0, Math.min(n - 1, Math.floor((y - y0) / pasY)));
  const cases = Array.from({ length: n * n }, () => []);
  for (const t of triangles) {
    const [a, b, c] = [sommets[t[0]], sommets[t[1]], sommets[t[2]]];
    for (let j = rang(Math.min(a[1], b[1], c[1])), jf = rang(Math.max(a[1], b[1], c[1])); j <= jf; j++) {
      for (let i = colonne(Math.min(a[0], b[0], c[0])), fi = colonne(Math.max(a[0], b[0], c[0])); i <= fi; i++) cases[j * n + i].push(t);
    }
  }
  return (x, y) => {
    let haut = null;
    for (const [i, j, k] of cases[rang(y) * n + colonne(x)]) {
      const a = sommets[i], b = sommets[j], c = sommets[k];
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(d) < 1e-9) continue;                                 // triangle vertical
      const p = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
      const q = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
      if (p < -1e-9 || q < -1e-9 || p + q > 1 + 1e-9) continue;
      const z = p * a[2] + q * b[2] + (1 - p - q) * c[2];
      if (haut === null || z > haut) haut = z;
    }
    return haut;
  };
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
  const centre = centreMaillage(maillage.sommets), hauteur = indexerSurface(maillage);
  return cheminsLive(elements).map(({ chemin }, i) => {
    const points = decouper(chemin).map(([u, v]) => {
      const [x, y] = plateauVers3d(u, v, 0, pose, centre);
      return [x, y, hauteur(x, y) ?? centre.zmin];
    });
    return { troncon: i, type: points.length < 2 ? "dwell" : "dose", points, couleurs: points.map(() => COULEUR) };
  });
}

// `prendre(recette, voulue) -> Promise<url>`. Une photo à la fois, gardée par version de recette ; un échec (robot en train
// de tracer, pas de 3D…) rend null et sera retenté au prochain affichage. `voulue()` faux (page quittée) : pas de calcul.
export function creerVignettes(prendre) {
  const gardees = new Map();
  let file = Promise.resolve();
  return (recette, voulue = () => true) => {
    const cle = JSON.stringify([recette.id, recette.modifie]);
    let g = gardees.get(cle);
    if (g) g.voulue = voulue;                      // le dernier qui la demande décide
    else {
      g = { voulue };
      g.photo = file.then(async () => {
        const encore = () => g.voulue();
        if (!encore()) throw new Error("not wanted");
        return prendre(recette, encore);
      }).catch(() => { gardees.delete(cle); return null; });
      file = g.photo;
      gardees.set(cle, g);
    }
    return g.photo;
  };
}

export async function photographier(recette, appeler, voulue = () => true) {
  const [{ monterVuePiece }, maillage] = await Promise.all([import("../atelier/vue-piece.js"), appeler(`/api/piece/${recette.piece.id}`)]);
  if (!voulue()) throw new Error("not wanted");              // page quittée pendant le chargement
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
