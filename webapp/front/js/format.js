// Nombres à la française : virgule décimale, une décimale par défaut.
export function decimale(valeur, n = 1) {
  return valeur.toFixed(n).replace(".", ",");
}
