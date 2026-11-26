// Graphique du débit (V) en fonction du parcours (mm) d'un cordon. On y déplace les nœuds au stylet, au doigt ou à la souris.
//  - Perso : toucher la courbe ajoute un nœud, glisser le déplace, double appui / clic droit / bouton le retire.
//  - Rampe : glisser les deux extrémités ; Constant : glisser la ligne. Sinus : courbe seule (réglages en champs).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { courbe, ajouterNoeudPerso, deplacerNoeudPerso, retirerNoeudPerso, tensionA } from "./profils.js";
import { borner } from "../manuel/debit.js";

const NS = "http://www.w3.org/2000/svg";
const L = 300, H = 150, MG = 30, MD = 8, MH = 8, MB = 22;       // cadre du graphique et marges
const W = L - MG - MD, HT = H - MH - MB;
const X = (f) => MG + f * W, Y = (v) => MH + HT * (1 - v / 10);
const noeud = (tag, attrs = {}, texte) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (texte !== undefined) n.textContent = texte;
  return n;
};

// lire() -> {profil (ou null = débit hérité), longueurMm, debitHerite} ; ecrire(profil) enregistre.
export function monterGraphe(racine, { lire, ecrire }) {
  const svg = noeud("svg", { viewBox: `0 0 ${L} ${H}`, class: "graphe", role: "img", "aria-label": "Débit en fonction du parcours" });
  const legende = el("div", "hint graphe-legende");
  const retirer = el("button", "btn sm", "Retirer le nœud"); retirer.type = "button";
  const rang = el("div", "graphe-rang"); rang.append(legende, retirer);
  racine.append(svg, rang);
  let choisi = -1, glisse = null;

  const etat = () => {
    const { profil, longueurMm, debitHerite } = lire();
    return { profil: profil || { type: "constant", debit_v: debitHerite }, longueurMm, reel: profil };
  };
  const pos = (e) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return [Math.min(1, Math.max(0, (p.x - MG) / W)), borner(10 * (1 - (p.y - MH) / HT))];
  };

  function poignees(profil) {
    if (profil.type === "perso") return profil.noeuds.map(([f, v], i) => [i, f, v]);
    if (profil.type === "rampe") return [[0, 0, profil.debut_v], [1, 1, profil.fin_v]];
    if (profil.type === "constant") return [[0, 0.5, profil.debit_v]];
    return [];
  }

  function rendre() {
    const { profil, longueurMm } = etat();
    svg.replaceChildren();
    for (let v = 0; v <= 10; v += 2) {
      svg.append(noeud("line", { x1: MG, x2: L - MD, y1: Y(v), y2: Y(v), class: "gg" }));
      svg.append(noeud("text", { x: MG - 4, y: Y(v) + 3, class: "gx", "text-anchor": "end" }, String(v)));
    }
    for (const f of [0, 0.5, 1]) svg.append(noeud("text", { x: X(f), y: H - 6, class: "gx", "text-anchor": f === 0 ? "start" : f === 1 ? "end" : "middle" }, `${Math.round(f * longueurMm)} mm`));
    svg.append(noeud("text", { x: 2, y: MH + 2, class: "gx" }, "V"));
    const points = courbe(profil, longueurMm, 120).map(([f, v]) => `${X(f).toFixed(1)},${Y(borner(v)).toFixed(1)}`);
    svg.append(noeud("polyline", { points: points.join(" "), class: "gc" }));
    const hs = poignees(profil);
    if (choisi >= hs.length) choisi = -1;
    for (const [i, f, v] of hs) {
      svg.append(noeud("circle", { cx: X(f), cy: Y(v), r: 18, class: "gzone", "data-i": i }));
      svg.append(noeud("circle", { cx: X(f), cy: Y(v), r: i === choisi ? 7 : 5, class: i === choisi ? "gn sel" : "gn" }));
    }
    const sel = hs.find((h) => h[0] === choisi);
    legende.textContent = sel ? `Nœud ${choisi + 1} · ${Math.round(sel[1] * longueurMm)} mm · ${decimale(sel[2], 1)} V`
      : profil.type === "perso" ? "Toucher la courbe pour ajouter un nœud, glisser pour déplacer."
      : profil.type === "sinus" ? "Réglages du sinus dans les champs ci-dessous."
      : "Glisser les points pour régler le débit.";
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
    if (i < 0 && profil.type === "perso") {
      const [f, v] = pos(e);
      const nouveau = ajouterNoeudPerso(profil, f, v);
      i = nouveau.noeuds.findIndex(([nf, nv]) => nv === borner(v) && Math.abs(nf - Math.min(0.999, Math.max(0.001, f))) < 1e-9);
      ecrire(nouveau);
    }
    if (i < 0) return;
    choisi = i; glisse = i;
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
    if (apres !== profil) { choisi = -1; ecrire(apres); }
  };
  svg.addEventListener("dblclick", (e) => { const c = e.target.closest ? e.target.closest("[data-i]") : null; if (c) { choisi = Number(c.dataset.i); retirerChoisi(); } });
  svg.addEventListener("contextmenu", (e) => { e.preventDefault(); const c = e.target.closest ? e.target.closest("[data-i]") : null; if (c) { choisi = Number(c.dataset.i); retirerChoisi(); } });
  retirer.addEventListener("click", retirerChoisi);

  rendre();
  return { rendre, tensionA };
}
