// Panneau « Import part » : envoie le STL au serveur, montre la pièce en 3D, la pose sur le plateau.
// La vue 3D (vue-piece.js) n'est chargée qu'ici ; si elle ne peut pas s'ouvrir, la pièce se pose quand même.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { creerPieceProjet, avertissementUnites } from "./piece.js";

export function monterPiecePanneau(racine, { appeler, fichier, plateau, conteneurVue, onPoser, onFermer }) {
  let demonte = false, piece = null, relief = null, vue = null, original = null, choixFace = false;
  const bloc = el("div", "bloc");
  const bFermer = el("button", "btn sm", "✕ Close"); bFermer.type = "button"; bFermer.setAttribute("aria-label", "Close the part import");
  const entete = el("div", "entete-el"); entete.append(el("h4", "", "Part"), bFermer);
  const titre = el("p", "point-titre", fichier.name);
  const msg = el("div", "alerte warn"); msg.setAttribute("role", "status");
  const unites = el("div", "alerte warn"); unites.hidden = true;
  const bPoser = el("button", "btn pri", "Place on table"); bPoser.type = "button"; bPoser.disabled = true;
  // Face d'appui : un appui sur une face de la vue 3D, la pièce est tournée pour reposer sur elle (nouvelle pièce côté serveur).
  const bFace = el("button", "btn sm", "Choose the face that rests on the table"); bFace.type = "button"; bFace.disabled = true;
  const bOrigine = el("button", "btn sm", "Original orientation"); bOrigine.type = "button"; bOrigine.hidden = true;
  bFace.title = "Then click a flat face of the part in the 3D view";
  bloc.append(entete, titre, msg, unites, bFace, bOrigine, bPoser, el("p", "hint", "Then draw on it with the usual tools."));
  racine.replaceChildren(bloc);

  const montrer = (texte, genre = "warn") => { msg.hidden = !texte; msg.textContent = texte || ""; msg.className = "alerte " + genre; };

  async function ouvrirVue() {
    try {
      const { monterVuePiece } = await import("./vue-piece.js");
      if (demonte) return;
      if (vue) vue.demonter();
      vue = monterVuePiece(conteneurVue, { ...piece, onFace: () => {}, onPoint: (x, y, z, index) => { if (choixFace) orienter(index); } });
    } catch (_) {
      if (!demonte) conteneurVue.replaceChildren(el("p", "", "3D view unavailable on this device."));
    }
  }

  async function orienter(index) {
    choixFace = false; bFace.textContent = "Choose the face that rests on the table";
    montrer("Turning the part…"); bPoser.disabled = true;
    try {
      const r = await appeler(`/api/piece/${piece.id}/orienter`, { methode: "POST", corps: { triangle: index, nom: piece.nom } });
      if (demonte) return;
      if (!original) original = piece;
      await afficher(r);
      bOrigine.hidden = false;
      if (r.face_au_contact === false) montrer("This face does not touch the table: the part rests on other points. Check it is stable, or pick a large flat face.");
    } catch (e) { if (!demonte) { montrer(e.message || String(e), "err"); bPoser.disabled = !relief; } }
  }
  bFace.addEventListener("click", () => {
    choixFace = !choixFace;
    bFace.textContent = choixFace ? "Click a face in the 3D view… (cancel)" : "Choose the face that rests on the table";
    montrer(choixFace ? "Click the flat face of the part that should lie on the table." : "");
  });
  bOrigine.addEventListener("click", async () => { if (original) { const o = original; original = null; bOrigine.hidden = true; await afficher(o); } });

  async function afficher(reponse) {
    piece = reponse; relief = null;
    titre.textContent = `${piece.nom} · ${piece.dimensions.map((d) => decimale(d, 1)).join(" × ")} mm`;
    const alerte = avertissementUnites(piece.dimensions, plateau);
    unites.hidden = !alerte; unites.textContent = alerte || "";
    await ouvrirVue();
    relief = await appeler(`/api/piece/${piece.id}/relief?pas=2`);
    if (demonte) return;
    montrer(""); bPoser.disabled = false; bFace.disabled = false;
  }

  async function importer() {
    montrer("Reading the part…");
    conteneurVue.replaceChildren();
    try {
      const reponse = await appeler(`/api/piece?nom=${encodeURIComponent(fichier.name)}`, { methode: "POST", brut: fichier });
      if (demonte) return;
      await afficher(reponse);
    } catch (e) { if (!demonte) montrer(e.message || String(e), "err"); }
  }

  bFermer.addEventListener("click", () => onFermer());
  bPoser.addEventListener("click", () => { if (piece && relief) onPoser(creerPieceProjet(piece, relief, plateau)); });
  importer();
  return { demonter() { demonte = true; if (vue) vue.demonter(); conteneurVue.replaceChildren(); racine.replaceChildren(); } };
}
