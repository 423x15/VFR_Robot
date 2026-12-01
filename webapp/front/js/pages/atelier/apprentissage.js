// Panneau « Robot » de l'Atelier (outils Curve et Height) : pavé de déplacement + actions d'apprentissage + graphe de hauteur.
// Le DOM seulement : la logique (marquer un Z, aller au-dessus…) est fournie par atelier.js via `actions`.
import { el } from "../../dom.js";
import { monterPave } from "../manuel/pave.js";

const NS = "http://www.w3.org/2000/svg";
const noeud = (nom, attrs) => { const n = document.createElementNS(NS, nom); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

// actions : { allerIci, definirZ, effacerZ, ajouterPoint, marquerBrouillon } (async, renvoient un message ou lèvent une erreur)
export function monterApprentissage(conteneur, { store, actions }) {
  const racine = el("div", "bloc apprentissage"); racine.hidden = true;
  const zonePave = el("div"), msg = el("div", "alerte"); msg.hidden = true;
  const bouton = (texte, info, action) => {
    const b = el("button", "btn sm", texte); b.type = "button"; b.title = info;
    b.addEventListener("click", async () => {
      try { montrer((await action()) || "", true); } catch (e) { montrer(e.message || String(e)); }
    });
    return b;
  };
  const bAller = bouton("Go here", "The robot moves above the selected point, at travel height (it does not go down).", () => actions.allerIci());
  const bZ = bouton("Set Z", "Store the robot's current height as the Z of the selected point.", () => actions.definirZ());
  const bEffacer = bouton("Clear Z", "Remove the height of the selected point (back to the recipe's Dispense Z).", () => actions.effacerZ());
  const bAjouter = bouton("Add point at robot", "Add a curve point where the robot's tip is now, with its height.", () => actions.ajouterPoint());
  const bMarquer = bouton("Mark robot position", "Add a curve point where the robot's tip is now, with its height.", () => actions.marquerBrouillon());
  const rangee = el("div", "rangee-boutons");
  rangee.append(bAller, bZ, bEffacer, bAjouter, bMarquer);
  const svg = noeud("svg", { viewBox: "0 0 240 90", class: "graphe-z" });
  const alerte = el("div", "alerte warn"); alerte.hidden = true;
  racine.append(el("h4", "", "Robot"), zonePave, rangee, msg, el("h4", "", "Height"), svg, alerte);
  conteneur.append(racine);

  let pave = null;
  function montrer(texte, ok = false) { msg.hidden = !texte; msg.textContent = texte; msg.className = "alerte " + (ok ? "ok" : "err"); }

  function dessiner(courbe, stations) {
    svg.replaceChildren();
    if (!courbe || !courbe.length) return;
    const zs = courbe.map(([, z]) => z), mini = Math.min(...zs, ...stations.map((s) => s.z)), maxi = Math.max(...zs, ...stations.map((s) => s.z));
    const marge = Math.max(1, (maxi - mini) * 0.15), haut = mini - marge, bas = maxi + marge;
    const X = (f) => 10 + f * 220, Y = (z) => 8 + ((z - haut) / (bas - haut)) * 70;          // Z croissant vers le bas : la pointe descend
    svg.append(noeud("path", { d: courbe.map(([f, z], i) => `${i ? "L" : "M"}${X(f).toFixed(1)} ${Y(z).toFixed(1)}`).join(""), class: "courbe-z" }));
    stations.forEach((s, i) => {
      svg.append(noeud("circle", { cx: X(s.f), cy: Y(s.z), r: 4, class: "repere-z" }));
      const t = noeud("text", { x: X(s.f), y: 88, class: "etiquette-z", "text-anchor": "middle" }); t.textContent = `${Math.round(s.z * 10) / 10}`; svg.append(t);
    });
  }

  return {
    position: () => (pave ? pave.position() : null),
    montrer,
    // contexte : { visible, outil, type ("point"|"cordon"|null), courbe: bool, station: bool, courbeZ, stations, alerte }
    maj(c) {
      racine.hidden = !c.visible;
      if (c.visible && !pave) pave = monterPave(zonePave, { store });
      if (!c.visible && pave) { pave.demonter(); pave = null; }
      const hauteur = c.outil === "hauteur", cordon = c.type === "cordon";
      bAller.hidden = !(hauteur && c.type); bZ.hidden = !(hauteur && c.type);
      bEffacer.hidden = !(hauteur && cordon && c.station);
      bAjouter.hidden = !(hauteur && cordon && c.courbe);
      bMarquer.hidden = c.outil !== "courbe";
      svg.parentElement.querySelectorAll("h4")[1].hidden = svg.hidden = !(hauteur && cordon);
      dessiner(hauteur && cordon ? c.courbeZ : null, c.stations || []);
      alerte.hidden = !c.alerte; alerte.textContent = c.alerte || "";
    },
    demonter() { if (pave) pave.demonter(); racine.remove(); },
    racine,
  };
}
