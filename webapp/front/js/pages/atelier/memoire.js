// Mémoire locale du projet de l'Atelier : survit au rechargement de la page (localStorage). Tout échec est silencieux.
import { recetteInitiale } from "./modele.js";

const CLE = "vfr.atelier.projet";
const stockageDefaut = () => { try { return globalThis.localStorage; } catch (_) { return null; } };

export function sauvegarder(projet, stockage = stockageDefaut()) {
  try {
    const { recette, elements, piece, image_fond } = projet.etat();
    const source = projet.source();
    stockage.setItem(CLE, JSON.stringify({ recette, elements, piece, image_fond, source }));
  } catch (_) { /* quota, navigation privée… : on perd seulement la mémoire locale */ }
}

const fini = (v) => typeof v === "number" && Number.isFinite(v);
const estPaire = (p) => Array.isArray(p) && p.length === 2 && fini(p[0]) && fini(p[1]);
const estElement = (e) => !!e && typeof e === "object" && (
  (e.type === "point" && fini(e.x) && fini(e.y)) ||
  (e.type === "cordon" && Array.isArray(e.chemin) && e.chemin.length >= 2 && e.chemin.every(estPaire)));

// Recette mémorisée (peut dater d'une ancienne forme) : champ par champ sur les valeurs par défaut, jamais de NaN.
function recetteSure(brute) {
  const base = recetteInitiale(null);
  const sortie = { ...base };
  for (const [k, v] of Object.entries(base)) {
    if (typeof v === "number" && fini(brute[k])) sortie[k] = brute[k];
    else if (typeof v === "string" && typeof brute[k] === "string") sortie[k] = brute[k];
  }
  for (const k of ["z_depot_mm", "z_deplacement_mm"]) if (fini(brute[k]) && !fini(brute.hauteur_mm)) sortie[k] = brute[k];   // à convertir
  return sortie;
}

export function restaurer(projet, stockage = stockageDefaut()) {
  try {
    const d = JSON.parse(stockage.getItem(CLE));
    if (!d || typeof d !== "object" || !d.recette || typeof d.recette !== "object"
        || !Array.isArray(d.elements) || !d.elements.every(estElement)) return false;
    const s = d.source && typeof d.source.id === "string" ? d.source : null;
    projet.charger({ id: s ? s.id : null, version: s && Number.isInteger(s.version) ? s.version : null,
      recette: recetteSure(d.recette), elements: d.elements.filter((e) => e.forme !== "piece"), piece: d.piece, image_fond: d.image_fond, instantane: s && typeof s.instantane === "string" ? s.instantane : null });
    return true;
  } catch (_) { return false; }
}

export function effacer(stockage = stockageDefaut()) {
  try { stockage.removeItem(CLE); } catch (_) { /* rien à faire */ }
}
