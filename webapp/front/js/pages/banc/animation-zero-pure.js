// Rythme de l'animation du zéro du plateau (pur) : pour chaque coin, descente, contact, remontée.
export const DUREES = { descente: 1.2, contact: 0.7, remontee: 0.6 };
export const HAUTEUR_DEPART_MM = 25;

export function phaseAnimation(t, nbCoins) {
  const cycle = DUREES.descente + DUREES.contact + DUREES.remontee;
  const total = cycle * Math.max(1, nbCoins), tt = ((t % total) + total) % total;
  const coin = Math.min(nbCoins - 1, Math.floor(tt / cycle)), x = tt - coin * cycle;
  let hauteur;
  if (x < DUREES.descente) hauteur = HAUTEUR_DEPART_MM * (1 - x / DUREES.descente);
  else if (x < DUREES.descente + DUREES.contact) hauteur = 0;
  else hauteur = HAUTEUR_DEPART_MM * ((x - DUREES.descente - DUREES.contact) / DUREES.remontee);
  return { coin, hauteur, contact: hauteur === 0 };
}
