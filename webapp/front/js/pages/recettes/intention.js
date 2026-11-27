// Action demandée à l'Atelier par la page Recettes (« Simuler » ou « Lancer »). L'Atelier ne lance jamais rien tout seul :
// il prépare seulement l'écran (message d'aide, focus) et l'opérateur clique lui-même.
let action = null;
export function demander(a) { action = a === "simuler" || a === "lancer" ? a : null; }
export function prendre() { const a = action; action = null; return a; }
