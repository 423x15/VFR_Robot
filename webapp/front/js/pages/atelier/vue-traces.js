// Bascule « Table | 3D » : la pièce et tous les tracés posés dessus (hauteurs de l'aperçu serveur) ; avec l'outil Curve,
// un appui sur la pièce ajoute un point.
import { el } from "../../dom.js";
import { monterLecteur } from "./lecteur.js";
import { centreMaillage, plateauVers3d, point3dVersPlateau, regionDuTriangle, brouillonBord } from "./piece.js";

export function monterVueTraces(conteneur, { appeler, projet, suivi, onPoint, ajouteDesPoints = () => false, onCordon = () => {} }) {
  let vue = null, centre = null, maillage = null, lecteur = null, trajetMontre = null, demonte = false;
  // actions sur la face touchée (hors outil Curve) : suivre son bord, ou le milieu d'une gorge plate
  const actions = el("div", "actions-face"); actions.hidden = true;
  const bBord = el("button", "btn pri", "Trace border"), bMilieu = el("button", "btn", "Trace groove centerline"), note = el("span", "hint");
  bBord.type = bMilieu.type = "button"; actions.append(bBord, bMilieu, note);
  let region = null, anneau = null;
  function choisirFace(index) {
    region = regionDuTriangle(maillage.regions, index);
    anneau = maillage.faces.find((f) => f.nature === "ring" && f.largeur_mm && f.triangles.includes(index)) || null;
    vue.choisir(region ? region.id : null);
    actions.hidden = !region;
    if (!region) return;
    bBord.disabled = !region.bord; bMilieu.hidden = !anneau;
    note.textContent = region.bord ? "" : "No clean border on this face: draw on it by hand.";
  }
  const ajouter = (bord) => { const p = projet.etat().piece; if (p) { actions.hidden = true; vue.choisir(null); onCordon(brouillonBord(bord, p.pose)); } };
  bBord.addEventListener("click", () => { if (region && region.bord) ajouter(region.bord); });
  bMilieu.addEventListener("click", async () => {
    try {
      const t = await appeler(`/api/piece/${maillage.id}/trajectoire`, { methode: "POST", corps: { face: anneau.id, operation: "centerline" } });
      if (!demonte) ajouter(t.chemin_local);
    } catch (e) { note.textContent = e.message || String(e); }
  });
  conteneur.replaceChildren(el("p", "", "Loading the 3D view…"));
  async function ouvrir() {
    try {
      const id = projet.etat().piece.id;
      const [reponse, module] = await Promise.all([appeler(`/api/piece/${id}`), import("./vue-piece.js")]);
      if (demonte) return;
      maillage = reponse;
      centre = centreMaillage(maillage.sommets);
      vue = module.monterVuePiece(conteneur, { sommets: maillage.sommets, triangles: maillage.triangles, faces: maillage.regions,
        onPoint: (x, y, z, index) => {
          const p = projet.etat().piece;
          if (!p) return;
          if (!ajouteDesPoints()) { choisirFace(index); return; }
          actions.hidden = true;
          const [u, v] = point3dVersPlateau(x, y, z, p.pose, centre); onPoint(u, v);
        } });
      conteneur.append(actions);
      lecteur = monterLecteur(conteneur, { montrer: (position, profil) => {
        const piece = projet.etat().piece;
        vue.aiguille(profil, position && piece ? plateauVers3d(position.u, position.v, position.h, piece.pose, centre) : null, !!(position && position.raison));
      } });
      rendre();
    } catch (e) { if (!demonte) conteneur.replaceChildren(el("p", "", `3D view unavailable: ${e.message || e}`)); }
  }
  function rendre() {
    const p = projet.etat().piece, a = suivi.apercu();
    if (!vue || !p) return;
    const poser = (u, v, h) => plateauVers3d(u, v, h, p.pose, centre);
    const refus = suivi.refus();
    vue.montrer((a || []).map((c) => c.points.map(([u, v, h]) => poser(u, v, h))), refus.map((r) => poser(r.u, r.v, r.h)));
    const trajet = suivi.trajet();
    if (trajet !== trajetMontre) {
      trajetMontre = trajet;
      vue.deplacements(trajet.filter((t) => t.type !== "dose" && t.type !== "dwell").map((t) => t.points.map(([u, v, h]) => poser(u, v, h))));
    }
    lecteur.rendre(trajet, refus, suivi.aiguille());
  }
  ouvrir();
  return { rendre, demonter() { demonte = true; if (lecteur) lecteur.demonter(); if (vue) vue.demonter(); conteneur.replaceChildren(); } };
}
