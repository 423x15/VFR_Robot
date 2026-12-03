// Panneau « Import part » : envoie le STL au serveur, montre la pièce en 3D, la pose sur le plateau.
// La vue 3D (vue-piece.js) n'est chargée qu'ici ; si elle ne peut pas s'ouvrir, la pièce se pose quand même.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { creerPieceProjet, avertissementUnites } from "./piece.js";

export function monterPiecePanneau(racine, { appeler, fichier, plateau, conteneurVue, onPoser, onFermer }) {
  let demonte = false, piece = null, relief = null, vue = null;
  const bloc = el("div", "bloc");
  const bFermer = el("button", "btn sm", "✕ Close"); bFermer.type = "button"; bFermer.setAttribute("aria-label", "Close the part import");
  const entete = el("div", "entete-el"); entete.append(el("h4", "", "Part"), bFermer);
  const titre = el("p", "point-titre", fichier.name);
  const msg = el("div", "alerte warn"); msg.setAttribute("role", "status");
  const unites = el("div", "alerte warn"); unites.hidden = true;
  const bPoser = el("button", "btn pri", "Place on table"); bPoser.type = "button"; bPoser.disabled = true;
  bloc.append(entete, titre, msg, unites, bPoser, el("p", "hint", "Then draw on it with the usual tools."));
  racine.replaceChildren(bloc);

  const montrer = (texte, genre = "warn") => { msg.hidden = !texte; msg.textContent = texte || ""; msg.className = "alerte " + genre; };

  async function ouvrirVue() {
    try {
      const { monterVuePiece } = await import("./vue-piece.js");
      if (demonte) return;
      vue = monterVuePiece(conteneurVue, { ...piece, onFace: () => {} });
    } catch (_) {
      if (!demonte) conteneurVue.replaceChildren(el("p", "", "3D view unavailable on this device."));
    }
  }

  async function importer() {
    montrer("Reading the part…");
    conteneurVue.replaceChildren();
    try {
      const reponse = await appeler(`/api/piece?nom=${encodeURIComponent(fichier.name)}`, { methode: "POST", brut: fichier });
      if (demonte) return;
      piece = reponse;
      titre.textContent = `${piece.nom} · ${piece.dimensions.map((d) => decimale(d, 1)).join(" × ")} mm`;
      const alerte = avertissementUnites(piece.dimensions, plateau);
      unites.hidden = !alerte; unites.textContent = alerte || "";
      ouvrirVue();
      relief = await appeler(`/api/piece/${piece.id}/relief?pas=2`);
      if (demonte) return;
      montrer(""); bPoser.disabled = false;
    } catch (e) { if (!demonte) montrer(e.message || String(e), "err"); }
  }

  bFermer.addEventListener("click", () => onFermer());
  bPoser.addEventListener("click", () => { if (piece && relief) onPoser(creerPieceProjet(piece, relief, plateau)); });
  importer();
  return { demonter() { demonte = true; if (vue) vue.demonter(); conteneurVue.replaceChildren(); racine.replaceChildren(); } };
}
