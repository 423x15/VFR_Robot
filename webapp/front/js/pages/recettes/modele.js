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

export function filtrer(resumes, { texte = "", categorie = "toutes" } = {}) {
  const q = sansAccent(texte).trim();
  return resumes.filter((r) =>
    (categorie === "toutes" || r.categorie === categorie) &&
    (!q || sansAccent(r.nom).includes(q) || sansAccent(r.materiau).includes(q)));
}

export function meta(r) {
  const n = r.nb_elements;
  return `${n} ${n > 1 ? "elements" : "element"} · ${Math.round(r.duree_s)} s`;
}

const L = 320, H = 300;                       // taille de la vignette, comme la maquette
const fini = (v) => typeof v === "number" && Number.isFinite(v);
const arrondi = (v) => Math.round(v * 10) / 10;

// SVG du tracé (repère plateau → vignette 320 × 300). Classes `tr` (cordon) et `pt` (point) : couleurs du thème.
export function vignetteSvg(elements, plateau, reglage) {
  const largeur = fini(plateau?.largeur) && plateau.largeur > 0 ? plateau.largeur : L;
  const profondeur = fini(plateau?.profondeur) && plateau.profondeur > 0 ? plateau.profondeur : H;
  const sx = L / largeur, sy = H / profondeur;
  const X = (u) => arrondi(u * sx), Y = (v) => arrondi(v * sy);
  const corps = [];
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
