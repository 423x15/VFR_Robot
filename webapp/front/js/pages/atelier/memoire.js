// Mémoire locale du projet de l'Atelier : survit au rechargement de la page (localStorage). Tout échec est silencieux.
const CLE = "vfr.atelier.projet";
const stockageDefaut = () => { try { return globalThis.localStorage; } catch (_) { return null; } };

export function sauvegarder(projet, stockage = stockageDefaut()) {
  try {
    const { recette, elements } = projet.etat();
    const source = projet.source();
    stockage.setItem(CLE, JSON.stringify({ recette, elements, source }));
  } catch (_) { /* quota, navigation privée… : on perd seulement la mémoire locale */ }
}

const estElement = (e) => e && typeof e === "object" && (e.type === "point" || e.type === "cordon");

export function restaurer(projet, stockage = stockageDefaut()) {
  try {
    const d = JSON.parse(stockage.getItem(CLE));
    if (!d || typeof d !== "object" || !d.recette || typeof d.recette !== "object"
        || !Array.isArray(d.elements) || !d.elements.every(estElement)) return false;
    const s = d.source && typeof d.source.id === "string" ? d.source : null;
    projet.charger({ id: s ? s.id : null, recette: d.recette, elements: d.elements, instantane: s ? s.instantane : null });
    return true;
  } catch (_) { return false; }
}

export function effacer(stockage = stockageDefaut()) {
  try { stockage.removeItem(CLE); } catch (_) { /* rien à faire */ }
}
