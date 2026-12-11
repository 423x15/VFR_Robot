// Panneau des liens vidéo d'une recette (dans la carte). Écrit par PATCH /api/recettes/{id}/meta : pas de nouvelle version,
// le statut « testé sur le robot réel » reste. Les liens ne sont cliquables que s'ils sont en http(s) (`urlSure`).
import { el } from "../../dom.js";
import { ajouterVideo, urlSure } from "./modele.js";

const VISIBILITES = [["client", "Customer-only"], ["publique", "Public"]];

export function panneauVideos(r, { appeler, apres, fermer }) {
  const panneau = el("div", "panneau-videos");
  const liste = el("ul", "liste-videos");
  const erreur = el("div", "menu-erreur"); erreur.setAttribute("role", "alert");

  async function ecrire(videos) {
    erreur.textContent = "";
    try { await appeler(`/api/recettes/${r.id}/meta`, { methode: "PATCH", corps: { videos } }); await apres(); }
    catch (e) { erreur.textContent = e.message || String(e); }
  }

  if (!r.videos.length) liste.append(el("li", "hint", "No video yet."));
  r.videos.forEach((v, i) => {
    const li = el("li", "video");
    const sure = urlSure(v.url);
    let lien;
    if (sure) { lien = el("a", "", v.note || sure); lien.href = sure; lien.target = "_blank"; lien.rel = "noopener noreferrer"; }
    else lien = el("span", "", v.note || "Invalid link");
    const badge = el("span", `badge ${v.visibilite === "publique" ? "b-ok" : "b-idle"}`, v.visibilite === "publique" ? "Public" : "Customer-only");
    const retirer = el("button", "lien", "Remove"); retirer.type = "button"; retirer.setAttribute("aria-label", "Remove this video link");
    retirer.addEventListener("click", () => ecrire(r.videos.filter((_, j) => j !== i)));
    li.append(lien, badge, retirer); liste.append(li);
  });

  const url = el("input", "val"); url.type = "url"; url.placeholder = "Paste a video link"; url.setAttribute("aria-label", "Video link");
  const note = el("input", "val"); note.type = "text"; note.placeholder = "Note (optional)"; note.maxLength = 200; note.setAttribute("aria-label", "Video note");
  const visibilite = el("select", "val"); visibilite.setAttribute("aria-label", "Who may see this video");
  for (const [valeur, texte] of VISIBILITES) { const o = el("option", "", texte); o.value = valeur; visibilite.append(o); }
  const ajouter = el("button", "btn sm pri", "Add"); ajouter.type = "button";
  ajouter.addEventListener("click", () => {
    try { ecrire(ajouterVideo(r.videos, { url: url.value, visibilite: visibilite.value, note: note.value })); }
    catch (e) { erreur.textContent = e.message; }
  });
  const fermerB = el("button", "lien", "Close"); fermerB.type = "button"; fermerB.addEventListener("click", fermer);
  const formulaire = el("div", "formulaire-video"); formulaire.append(url, note, visibilite, ajouter);
  panneau.append(liste, formulaire, erreur, fermerB);
  return panneau;
}
