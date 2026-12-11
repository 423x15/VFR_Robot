// Page Recettes : fonctions pures (libellés, filtre, vignette). Aucun accès au DOM ni au réseau.
import { zoneRecouvrement } from "../atelier/recouvrement.js";

const STATUTS = {
  teste_reel: { texte: "Tested on the real robot", classe: "b-ok" },
  simulation: { texte: "Simulation only", classe: "b-warn" },
};
export function libelleStatut(statut) {
  return STATUTS[statut] ? { ...STATUTS[statut] } : { texte: "Imported · not tested", classe: "b-idle" };
}

const sansAccent = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const AUCUN = "__aucun__";             // filtre « Unsorted » : recettes sans dossier
const DOSSIER_MAX = 40, VIDEOS_MAX = 10, URL_MAX = 500;
const cleDossier = (nom) => String(nom || "").trim().toLowerCase();

export function filtrer(resumes, { texte = "", categorie = "toutes", dossier = "tous" } = {}) {
  const q = sansAccent(texte).trim();
  return resumes.filter((r) =>
    (categorie === "toutes" || r.categorie === categorie) &&
    (dossier === "tous" || (dossier === AUCUN ? !cleDossier(r.dossier) : cleDossier(r.dossier) === cleDossier(dossier))) &&
    (!q || sansAccent(r.nom).includes(q) || sansAccent(r.materiau).includes(q)));
}

// Un dossier = un nom (casse et espaces de bord ignorés ; la première graphie rencontrée est gardée), trié sans casse.
export function dossiersDe(resumes) {
  const vus = new Map();
  for (const r of resumes) {
    const cle = cleDossier(r.dossier);
    if (!cle) continue;
    const v = vus.get(cle) || { nom: r.dossier.trim(), n: 0 };
    v.n += 1; vus.set(cle, v);
  }
  return [...vus.values()].sort((a, b) => a.nom.localeCompare(b.nom, "en", { sensitivity: "base" }));
}

// Saisie d'un nom de dossier → graphie à enregistrer (celle d'un dossier existant si le nom est le même, sinon la saisie).
export function nomDossier(saisie, existants = []) {
  const nom = String(saisie || "").trim();
  if (nom.length > DOSSIER_MAX) throw new Error(`Folder name: ${DOSSIER_MAX} characters at most.`);
  return existants.find((e) => cleDossier(e) === cleDossier(nom) && nom) ?? nom;
}

// Seules les adresses http(s) deviennent des liens cliquables (jamais javascript:, file:…).
export function urlSure(url) {
  return typeof url === "string" && url.length <= URL_MAX && /^https?:\/\/\S+$/.test(url) ? url : null;
}

export function ajouterVideo(videos, { url, visibilite = "client", note = "" }) {
  const u = String(url || "").trim();
  if (videos.length >= VIDEOS_MAX) throw new Error(`A recipe holds ${VIDEOS_MAX} videos at most.`);
  if (u.length > URL_MAX) throw new Error(`The link must not exceed ${URL_MAX} characters.`);
  if (!urlSure(u)) throw new Error("The link must be a web address (http or https).");
  return [...videos, { url: u, visibilite, note: String(note || "").trim() }];
}

// Corps du POST pour « Duplicate » (recette complète lue par GET) : sans id, version, dossier ni vidéos (rangés ensuite par PATCH).
export function copieDe(r, nomMax = 80) {
  const suffixe = " (copy)";
  const nom = r.nom.length + suffixe.length <= nomMax ? r.nom + suffixe : r.nom.slice(0, nomMax - suffixe.length) + suffixe;
  const copie = { nom, materiau: r.materiau, reglages: r.reglages, elements: r.elements };
  for (const k of ["description", "application", "produit", "diametre_cordon_mm", "tags"]) if (r[k] !== undefined && r[k] !== null) copie[k] = r[k];   // la recherche du MCP s'appuie sur la description
  if (r.piece) copie.piece = r.piece;
  if (r.image_fond) copie.image_fond = r.image_fond;
  return copie;
}

export function meta(r) {
  const n = r.nb_elements;
  return `${n} ${n > 1 ? "elements" : "element"} · ${Math.round(r.duree_s)} s`;
}

const L = 320, H = 300;                       // taille de la vignette, comme la maquette
const fini = (v) => typeof v === "number" && Number.isFinite(v);
const arrondi = (v) => Math.round(v * 10) / 10;

// Image de fond d'une recette, en mm du plateau. Sa hauteur n'est pas connue ici : boîte très haute, « meet » l'ajuste à
// la largeur et la centre.
export function imageSvg(f, transform = "") {
  if (!(f && /^[0-9a-f]{16}$/.test(f.id) && fini(f.u) && fini(f.v) && fini(f.largeur_mm))) return "";
  const l = f.largeur_mm, h = 100 * l;
  return `<image href="/api/images/${f.id}" x="${arrondi(f.u - l / 2)}" y="${arrondi(f.v - h / 2)}" width="${arrondi(l)}" height="${arrondi(h)}" preserveAspectRatio="xMidYMid meet" opacity="0.5"${transform ? ` transform="${transform}"` : ""}/>`;
}

// SVG du tracé (repère plateau → vignette 320 × 300). Classes `tr` (cordon) et `pt` (point) : couleurs du thème.
export function vignetteSvg(elements, plateau, reglage, image) {
  const largeur = fini(plateau?.largeur) && plateau.largeur > 0 ? plateau.largeur : L;
  const profondeur = fini(plateau?.profondeur) && plateau.profondeur > 0 ? plateau.profondeur : H;
  const sx = L / largeur, sy = H / profondeur;
  const X = (u) => arrondi(u * sx), Y = (v) => arrondi(v * sy);
  const corps = [imageSvg(image, `scale(${Math.round(sx * 10000) / 10000} ${Math.round(sy * 10000) / 10000})`)];
  for (const e of elements || []) {
    if (e.type === "point" && fini(e.x) && fini(e.y)) {
      corps.push(`<circle class="pt" cx="${X(e.x)}" cy="${Y(e.y)}" r="11"/>`);
    } else if (e.type === "cordon" && Array.isArray(e.chemin)) {
      const pts = e.chemin.filter((p) => Array.isArray(p) && fini(p[0]) && fini(p[1]));
      if (pts.length < 2) continue;
      const d = (liste) => liste.map((p, i) => `${i ? "L" : "M"}${X(p[0])} ${Y(p[1])}`).join("");
      corps.push(`<path class="tr" fill="none" stroke-width="7" d="${d(pts)}"/>`);
      const zone = pts.length === e.chemin.length ? zoneRecouvrement(e, reglage) : null;      // recouvrement de jonction (forme fermée)
      if (zone) corps.push(`<path class="recouvrement" fill="none" stroke-width="13" d="${d(zone)}"/>`);
    }
  }
  return `<svg viewBox="0 0 ${L} ${H}" xmlns="http://www.w3.org/2000/svg">${corps.join("")}</svg>`;
}
