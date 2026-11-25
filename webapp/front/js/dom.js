// Petit constructeur d'éléments DOM, partagé par les pages.
export function el(tag, classe, texte) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

// Ligne « libellé + champ numérique + unité » ; renvoie {ligne, champ}.
export function champNombre(libelle, valeur, unite, pas = "0.1") {
  const ligne = el("div", "champ");
  const label = el("label", "", libelle);
  const champ = el("input", "val");
  champ.type = "number"; champ.step = pas; champ.value = valeur;
  const droite = el("div", ""); droite.style.display = "flex"; droite.style.alignItems = "center";
  droite.append(champ, el("span", "unite", unite));
  ligne.append(label, droite);
  return { ligne, champ };
}
