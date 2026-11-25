// Gabarit des écrans pas encore construits (plans suivants).
export function monterBientot(conteneur, titre) {
  const carte = document.createElement("div");
  carte.className = "carte pad24 bientot";
  const h = document.createElement("h3"); h.textContent = titre;
  const p = document.createElement("p"); p.className = "hint";
  p.textContent = "Cet écran sera construit dans un prochain plan. En attendant, utiliser les anciennes pages.";
  carte.append(h, p);
  conteneur.replaceChildren(carte);
  return () => conteneur.replaceChildren();
}
