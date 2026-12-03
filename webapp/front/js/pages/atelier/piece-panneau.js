// Panneau « Part » : envoie le STL au serveur, liste les faces, demande la trajectoire de la face choisie, crée le cordon.
// La vue 3D (vue-piece.js) n'est chargée qu'ici ; si elle ne peut pas s'ouvrir, la liste des faces suffit.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { brouillonPiece, libelleFace, avertissementUnites, trace3d } from "./piece.js";

export function monterPiecePanneau(racine, { appeler, fichier, plateau, conteneurVue, onCreer, onFermer }) {
  let demonte = false, piece = null, face = null, operation = "centerline", retrait = 1, trajectoire = null, demande = 0, vue = null;
  const bloc = el("div", "bloc");
  const bFermer = el("button", "btn sm", "✕ Close"); bFermer.type = "button"; bFermer.setAttribute("aria-label", "Close the part import");
  const entete = el("div", "entete-el"); entete.append(el("h4", "", "Part"), bFermer);
  const titre = el("p", "point-titre", fichier.name);
  const msg = el("div", "alerte warn"); msg.setAttribute("role", "status");
  const unites = el("div", "alerte warn"); unites.hidden = true;
  const liste = el("div", "faces-piece");
  const reglages = el("div"); reglages.hidden = true;
  const seg = el("div", "seg"), bMediane = el("button", "", "Centerline"), bContour = el("button", "", "Outline");
  bMediane.type = bContour.type = "button"; seg.append(bMediane, bContour);
  const ligneRetrait = el("div", "champ"), champRetrait = el("input", "val");
  champRetrait.type = "number"; champRetrait.step = "0.5"; champRetrait.min = "0"; champRetrait.value = String(retrait);
  champRetrait.setAttribute("aria-label", "Inset (mm)");
  ligneRetrait.append(el("label", "", "Inset (mm)"), champRetrait);
  const resume = el("p", "resume-z");
  const bCreer = el("button", "btn pri", "Create bead"); bCreer.type = "button";
  reglages.append(seg, ligneRetrait, resume, bCreer);
  bloc.append(entete, titre, msg, unites, liste, reglages);
  racine.replaceChildren(bloc);

  const montrer = (texte, genre = "warn") => { msg.hidden = !texte; msg.textContent = texte || ""; msg.className = "alerte " + genre; };

  function rendre() {
    for (const b of liste.children) b.classList.toggle("on", Number(b.dataset.face) === (face && face.id));
    reglages.hidden = !face;
    if (!face) return;
    bMediane.disabled = face.nature !== "ring";
    bMediane.classList.toggle("on", operation === "centerline"); bContour.classList.toggle("on", operation === "outline");
    bMediane.setAttribute("aria-pressed", String(operation === "centerline")); bContour.setAttribute("aria-pressed", String(operation === "outline"));
    ligneRetrait.hidden = operation !== "outline";
    resume.textContent = trajectoire ? `Length: ${decimale(trajectoire.longueur_mm, 0)} mm` : "";
    bCreer.disabled = !trajectoire;
  }

  async function calculer() {
    const n = ++demande;
    trajectoire = null; montrer(""); if (vue) vue.tracer([]); rendre();
    try {
      const t = await appeler(`/api/piece/${piece.id}/trajectoire`, { methode: "POST", corps: { face: face.id, operation, retrait_mm: retrait } });
      if (demonte || n !== demande) return;                 // une demande plus récente a pris la place
      trajectoire = t;
      if (vue) vue.tracer(trace3d(t.chemin_local, piece.sommets, face.z));
    } catch (e) { if (!demonte && n === demande) montrer(e.message || String(e), "err"); }
    if (!demonte) rendre();
  }

  function choisir(id) {
    const f = piece && piece.faces.find((x) => x.id === id);
    if (!f) return;
    if (f.nature === "other") { montrer("This face is not supported: pick a plain face or a ring.", "warn"); return; }
    face = f; operation = f.nature === "ring" ? "centerline" : "outline";
    if (vue) vue.choisir(f.id);
    calculer();
  }

  async function ouvrirVue() {
    try {
      const { monterVuePiece } = await import("./vue-piece.js");
      if (demonte) return;
      vue = monterVuePiece(conteneurVue, { ...piece, onFace: choisir });
      if (face) vue.choisir(face.id);
      if (face && trajectoire) vue.tracer(trace3d(trajectoire.chemin_local, piece.sommets, face.z));
    } catch (_) {
      if (!demonte) conteneurVue.replaceChildren(el("p", "", "3D view unavailable on this device: pick a face in the list."));
    }
  }

  async function importer() {
    montrer("Reading the part…");
    conteneurVue.replaceChildren();
    try {
      const reponse = await appeler(`/api/piece?nom=${encodeURIComponent(fichier.name)}`, { methode: "POST", brut: fichier });
      if (demonte) return;
      piece = reponse;
    } catch (e) { if (!demonte) montrer(e.message || String(e), "err"); return; }
    titre.textContent = `${piece.nom} · ${piece.dimensions.map((d) => decimale(d, 1)).join(" × ")} mm`;
    const alerte = avertissementUnites(piece.dimensions, plateau);
    unites.hidden = !alerte; unites.textContent = alerte || "";
    montrer(piece.faces.length ? "" : "No flat face facing up: re-export the part with Z up.");
    for (const f of piece.faces) {
      const b = el("button", "btn sm", libelleFace(f)); b.type = "button"; b.dataset.face = String(f.id);
      b.disabled = f.nature === "other";
      b.addEventListener("click", () => choisir(f.id));
      liste.append(b);
    }
    rendre();
    ouvrirVue();
  }

  bFermer.addEventListener("click", () => onFermer());
  bMediane.addEventListener("click", () => { operation = "centerline"; calculer(); });
  bContour.addEventListener("click", () => { operation = "outline"; calculer(); });
  champRetrait.addEventListener("change", () => { retrait = Number(champRetrait.value); calculer(); });
  bCreer.addEventListener("click", () => { if (trajectoire) onCreer(brouillonPiece(trajectoire, piece.nom, plateau)); });
  importer();
  return { demonter() { demonte = true; if (vue) vue.demonter(); conteneurVue.replaceChildren(); racine.replaceChildren(); } };
}
