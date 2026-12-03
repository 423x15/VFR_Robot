// Bascule « Table | 3D » : la pièce et tous les tracés posés dessus (hauteurs de l'aperçu serveur) ; avec l'outil Curve,
// un appui sur la pièce ajoute un point.
import { el } from "../../dom.js";
import { centreMaillage, plateauVers3d, point3dVersPlateau } from "./piece.js";

export function monterVueTraces(conteneur, { appeler, projet, suivi, onPoint }) {
  let vue = null, centre = null, demonte = false;
  conteneur.replaceChildren(el("p", "", "Loading the 3D view…"));
  async function ouvrir() {
    try {
      const id = projet.etat().piece.id;
      const [maillage, module] = await Promise.all([appeler(`/api/piece/${id}`), import("./vue-piece.js")]);
      if (demonte) return;
      centre = centreMaillage(maillage.sommets);
      vue = module.monterVuePiece(conteneur, { sommets: maillage.sommets, triangles: maillage.triangles,
        onPoint: (x, y, z) => { const p = projet.etat().piece; if (p) { const [u, v] = point3dVersPlateau(x, y, z, p.pose, centre); onPoint(u, v); } } });
      rendre();
    } catch (e) { if (!demonte) conteneur.replaceChildren(el("p", "", `3D view unavailable: ${e.message || e}`)); }
  }
  function rendre() {
    const p = projet.etat().piece, a = suivi.apercu();
    if (!vue || !p) return;
    const poser = (u, v, h) => plateauVers3d(u, v, h, p.pose, centre);
    const refus = suivi.refus().map((r) => poser(r.u, r.v, p.hauteur_max));
    vue.montrer((a || []).map((c) => c.points.map(([u, v, h]) => poser(u, v, h))), refus);
  }
  ouvrir();
  return { rendre, demonter() { demonte = true; if (vue) vue.demonter(); conteneur.replaceChildren(); } };
}
