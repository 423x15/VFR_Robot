// Garde de navigation : le mode démo l'active pour qu'un geste retour ou un lien ne sorte pas de l'écran de démo.
let active = false;
export const definirGarde = (v) => { active = !!v; };
export const gardeActive = () => active;
