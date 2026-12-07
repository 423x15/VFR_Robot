// Bascule « Table | 3D » : le plateau, la pièce STL s'il y en a une, et le trajet prévu (aperçu serveur) façon logiciel de
// tranchage : cordons posés sur la surface, couleur du débit, aiguille animée à la hauteur de dépôt, cordons qui apparaissent
// pendant la lecture. Avec une pièce et l'outil Curve, un appui sur la pièce ajoute un point.
import { el } from "../../dom.js";
import { monterLecteur } from "./lecteur.js";
import { centreMaillage, plateauVers3d, point3dVersPlateau, regionDuTriangle, brouillonBord } from "./piece.js";
import { construireRequete } from "./execution.js";
import { cordonsDuTrajet, revelation, texteEcart } from "./scene3d.js";

// Clé de la vue : on la reconstruit quand la pièce ou sa pose change (le plateau est dessiné dans le repère de la pièce).
export const cleVue3d = (piece) => (piece ? JSON.stringify([piece.id, piece.pose]) : "plateau");

export function monterVueTraces(conteneur, { appeler, projet, suivi, getPlateau, onPoint, ajouteDesPoints = () => false, onCordon = () => {} }) {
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
  // repère plateau (u à droite, v vers l'avant, h vers le haut) -> repère de la scène
  const poser = (u, v, h) => {
    const p = projet.etat().piece;
    return p && centre ? plateauVers3d(u, v, h, p.pose, centre) : [u, -v, h];
  };
  conteneur.replaceChildren(el("p", "", "Loading the 3D view…"));
  async function ouvrir() {
    try {
      const piece = projet.etat().piece, module = await import("./vue-piece.js");
      if (piece) {
        maillage = await appeler(`/api/piece/${piece.id}`);
        centre = centreMaillage(maillage.sommets);
      }
      if (demonte) return;
      const pl = getPlateau();
      vue = module.monterVuePiece(conteneur, { sommets: maillage ? maillage.sommets : [], triangles: maillage ? maillage.triangles : [],
        faces: maillage ? maillage.regions : [], plateau: { largeur: pl.largeur, profondeur: pl.profondeur, vers3d: poser },
        onPoint: maillage ? (x, y, z, index) => {
          const p = projet.etat().piece;
          if (!p) return;
          if (!ajouteDesPoints()) { choisirFace(index); return; }
          actions.hidden = true;
          const [u, v] = point3dVersPlateau(x, y, z, p.pose, centre); onPoint(u, v);
        } : null });
      conteneur.append(actions);
      lecteur = monterLecteur(conteneur, {
        montrer: (position, profil) => vue.aiguille(profil, position ? poser(position.u, position.v, position.h) : null, !!(position && position.raison)),
        onInstant: (instant) => vue.reveler(revelation(trajetMontre || [], instant)),
      });
      rendre();
    } catch (e) { if (!demonte) conteneur.replaceChildren(el("p", "", `3D view unavailable: ${e.message || e}`)); }
  }
  function rendre() {
    if (!vue) return;
    const etat = projet.etat(), a = suivi.apercu(), refus = suivi.refus();
    vue.montrer(etat.piece ? (a || []).map((c) => c.points.map(([u, v, h]) => poser(u, v, h))) : [], refus.map((r) => poser(r.u, r.v, r.h)));
    const trajet = suivi.trajet();
    if (trajet !== trajetMontre) {
      trajetMontre = trajet;
      vue.deplacements(trajet.filter((t) => t.type !== "dose" && t.type !== "dwell").map((t) => t.points.map(([u, v, h]) => poser(u, v, h))));
      const elements = construireRequete(etat, { sansDosage: true }).elements;
      vue.cordons(cordonsDuTrajet(trajet, elements).map((c) => ({ ...c, points: c.points.map(([u, v, h]) => poser(u, v, h)) })));
    }
    lecteur.rendre(trajet, refus, suivi.aiguille());
    lecteur.note(texteEcart(etat.recette, etat.piece) + (etat.piece ? " It assumes the part sits at the shown position." : ""));
  }
  ouvrir();
  return { rendre, demonter() { demonte = true; if (lecteur) lecteur.demonter(); if (vue) vue.demonter(); conteneur.replaceChildren(); } };
}
