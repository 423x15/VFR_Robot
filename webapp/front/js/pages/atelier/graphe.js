// Graphique du débit (V) en fonction du parcours (mm) d'un cordon. On y déplace les nœuds au stylet, au doigt ou à la souris.
//  - Perso : toucher la courbe ajoute un nœud, glisser le déplace, double appui / clic droit / bouton le retire.
//  - Rampe : glisser les deux extrémités ; Constant : glisser la ligne. Sinus : courbe seule (réglages en champs).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { courbe, ajouterNoeudPerso, deplacerNoeudPerso, retirerNoeudPerso, tensionA, poigneesProfil } from "./profils.js";
import { borner } from "../manuel/debit.js";
import { poidsRampe } from "./recouvrement.js";

const NS = "http://www.w3.org/2000/svg";
const L = 300, H = 150, MG = 30, MD = 8, MH = 8, MB = 22;       // cadre du graphique et marges
const W = L - MG - MD, HT = H - MH - MB;
const Y = (v) => MH + HT * (1 - v / 10);
// Rampes de jonction d'une forme fermée : une aile grisée de chaque côté de la courbe modifiable. Largeur proportionnée à
// la longueur de la rampe, mais toujours lisible (34) et sans écraser le graphe (70).
export function largeurAile(rampe, longueurMm, largeur) {
  if (!rampe || !(rampe.mm > 0)) return 0;
  return Math.min(70, Math.max(34, (largeur * rampe.mm) / (longueurMm + 2 * rampe.mm)));
}
// La montée en [fraction, volts], de 0 jusqu'au débit `v` de la jonction.
export const traceRampe = (courbure, v, n = 20) => Array.from({ length: n + 1 }, (_, i) => [i / n, v * poidsRampe(i / n, courbure)]);
const noeud = (tag, attrs = {}, texte) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (texte !== undefined) n.textContent = texte;
  return n;
};

// lire() -> {profil (ou null = débit hérité), longueurMm, debitHerite, rampe: {mm, courbure} | null} ; ecrire(profil) enregistre.
export function monterGraphe(racine, { lire, ecrire, onChoix = () => {} }) {
  const svg = noeud("svg", { viewBox: `0 0 ${L} ${H}`, class: "graphe", role: "img", "aria-label": "Flow along the path" });
  const legende = el("div", "hint graphe-legende");
  const retirer = el("button", "btn sm", "Remove node"); retirer.type = "button";
  const rang = el("div", "graphe-rang"); rang.append(legende, retirer);
  const noteRampe = el("div", "hint", "Grey: automatic seam ramps. Their shape is set in Bench › Seam ramp.");
  racine.append(svg, rang, noteRampe);
  let aile = 0;                                       // largeur d'une aile grisée (0 : forme ouverte)
  const X = (f) => MG + aile + f * (W - 2 * aile);
  let choisi = -1, glisse = null;
  const definirChoix = (i) => { if (i !== choisi) { choisi = i; onChoix(i); } };

  const etat = () => {
    const { profil, longueurMm, debitHerite, rampe = null } = lire();
    return { profil: profil || { type: "constant", debit_v: debitHerite }, longueurMm, reel: profil, rampe };
  };
  const pos = (e) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return [Math.min(1, Math.max(0, (p.x - MG - aile) / (W - 2 * aile))), borner(10 * (1 - (p.y - MH) / HT))];
  };

  function rendre() {
    const { profil, longueurMm, rampe } = etat();
    aile = largeurAile(rampe, longueurMm, W);
    noteRampe.hidden = !aile;
    svg.replaceChildren();
    for (let v = 0; v <= 10; v += 2) {
      svg.append(noeud("line", { x1: MG, x2: L - MD, y1: Y(v), y2: Y(v), class: "gg" }));
      svg.append(noeud("text", { x: MG - 4, y: Y(v) + 3, class: "gx", "text-anchor": "end" }, String(v)));
    }
    for (const f of [0, 0.5, 1]) svg.append(noeud("text", { x: X(f), y: H - 6, class: "gx", "text-anchor": f === 0 ? "start" : f === 1 ? "end" : "middle" }, `${Math.round(f * longueurMm)} mm`));
    svg.append(noeud("text", { x: 2, y: MH + 2, class: "gx" }, "V"));
    const points = courbe(profil, longueurMm, 120).map(([f, v]) => `${X(f).toFixed(1)},${Y(borner(v)).toFixed(1)}`);
    svg.append(noeud("polyline", { points: points.join(" "), class: "gc" }));
    if (aile) {                                       // montée à gauche, descente (son miroir) à droite : non modifiables
      for (const [bord, sens, v] of [[MG, 1, tensionA(profil, 0, longueurMm)], [L - MD, -1, tensionA(profil, 1, longueurMm)]]) {
        svg.append(noeud("rect", { x: Math.min(bord, bord + sens * aile), y: MH, width: aile, height: HT, class: "gaile" }));
        const trace = traceRampe(rampe.courbure, borner(v)).map(([t, u]) => `${(bord + sens * t * aile).toFixed(1)},${Y(u).toFixed(1)}`);
        svg.append(noeud("polyline", { points: trace.join(" "), class: "grampe" }));
        const milieu = bord + (sens * aile) / 2;
        svg.append(noeud("text", { x: milieu, y: MH + 10, class: "gx", "text-anchor": "middle" }, "Ramp"));
        svg.append(noeud("text", { x: milieu, y: MH + 21, class: "gx", "text-anchor": "middle" }, `${Math.round(rampe.mm)} mm`));
      }
    }
    const hs = poigneesProfil(profil);
    if (choisi >= hs.length) definirChoix(-1);
    for (const [i, f, v] of hs) {
      svg.append(noeud("circle", { cx: X(f), cy: Y(v), r: 18, class: "gzone", "data-i": i }));
      svg.append(noeud("circle", { cx: X(f), cy: Y(v), r: i === choisi ? 7 : 5, class: i === choisi ? "gn sel" : "gn" }));
    }
    const sel = hs.find((h) => h[0] === choisi);
    legende.textContent = sel ? `Node ${choisi + 1} · ${Math.round(sel[1] * longueurMm)} mm · ${decimale(sel[2], 1)} V`
      : profil.type === "perso" ? "Touch the curve to add a node, drag to move it."
      : profil.type === "sinus" ? "Sine settings are in the fields below."
      : profil.type === "peinture" ? "Painted with the Flow brush (key B). Pick “Custom” to edit it as nodes."
      : "Drag the points to set the flow.";
    retirer.hidden = profil.type !== "perso";
    retirer.disabled = !(profil.type === "perso" && choisi > 0 && choisi < profil.noeuds.length - 1 && profil.noeuds.length > 2);
  }

  function appliquer(i, f, v) {
    const { profil } = etat();
    if (profil.type === "perso") ecrire(deplacerNoeudPerso(profil, i, f, v));
    else if (profil.type === "rampe") ecrire({ ...profil, [i === 0 ? "debut_v" : "fin_v"]: v });
    else if (profil.type === "constant") ecrire({ type: "constant", debit_v: v });
  }

  svg.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    const { profil } = etat();
    const cible = e.target.closest ? e.target.closest("[data-i]") : null;
    let i = cible ? Number(cible.dataset.i) : -1;
    if (i < 0 && aile) {                              // les ailes grisées ne se modifient pas
      const x = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()).x;
      if (x < MG + aile || x > L - MD - aile) return;
    }
    if (i < 0 && profil.type === "perso") {
      const [f, v] = pos(e);
      const nouveau = ajouterNoeudPerso(profil, f, v);
      i = nouveau.noeuds.findIndex(([nf, nv]) => nv === borner(v) && Math.abs(nf - Math.min(0.999, Math.max(0.001, f))) < 1e-9);
      ecrire(nouveau);
    }
    if (i < 0) return;
    definirChoix(i); glisse = i;
    try { svg.setPointerCapture(e.pointerId); } catch (_) { /* pointeur déjà relâché */ }
    rendre();
  });
  svg.addEventListener("pointermove", (e) => {
    if (glisse === null) return;
    const [f, v] = pos(e);
    appliquer(glisse, f, v);
  });
  const fin = () => { glisse = null; };
  svg.addEventListener("pointerup", fin); svg.addEventListener("pointercancel", fin);

  const retirerChoisi = () => {
    const { profil } = etat();
    if (profil.type !== "perso" || choisi < 0) return;
    const apres = retirerNoeudPerso(profil, choisi);
    if (apres !== profil) { definirChoix(-1); ecrire(apres); }
  };
  svg.addEventListener("dblclick", (e) => { const c = e.target.closest ? e.target.closest("[data-i]") : null; if (c) { definirChoix(Number(c.dataset.i)); retirerChoisi(); } });
  svg.addEventListener("contextmenu", (e) => { e.preventDefault(); const c = e.target.closest ? e.target.closest("[data-i]") : null; if (c) { definirChoix(Number(c.dataset.i)); retirerChoisi(); } });
  retirer.addEventListener("click", retirerChoisi);

  rendre();
  return { rendre, tensionA };
}
