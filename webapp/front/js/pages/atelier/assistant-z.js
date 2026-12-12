// Assistant « Check with robot » de l'Atelier : le robot vient au-dessus de chaque arrêt de l'élément, l'opérateur recale
// l'objet, descend la pointe en Z puis enregistre ce Z. Ce module : la logique pure (arrêts, enregistrement) puis le DOM.
// Les arrêts sont CALCULÉS (l'opérateur ne pose rien) et relus à chaque rendu : un élément déplacé déplace ses arrêts.
import { longueurChemin } from "./modele.js";
import { pointSurChemin } from "./courbe.js";
import { projeterSurChemin } from "./peinture.js";
import { pointAFraction, courbeZ } from "./hauteur.js";
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { monterPave, PAS_PIECE_MM } from "../manuel/pave.js";
import { nomElement, reglagesEffectifs, surfaceNommee } from "./modele.js";
import { surfaceEnvoyee } from "./execution.js";

export const PAS_ARRET_MM = 50;          // cordons longs (spirale, cordon libre, sinusoïde) : un arrêt tous les ~50 mm
const TOLERANCE_F = 0.005;               // même tolérance que projet.marquerZ pour reconnaître un repère existant

const fractionsDe = (element) => {
  if (element.forme === "ligne") return [0, 1];
  if (element.forme === "cercle") return [0, 0.25, 0.5, 0.75];
  const n = Math.max(1, Math.ceil(longueurChemin(element.chemin) / PAS_ARRET_MM - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => i / n);
};

// Arrêts : [{ u, v, f, ref, z }] ; ref = { index } (courbe), { f } (autre cordon), { point: true } (Dot) ; z = Z déjà
// enregistré à cet arrêt ou null.
export function arretsAssistant(element) {
  if (!element) return [];
  if (element.type === "point") {
    return [{ u: element.x, v: element.y, f: 0, ref: { point: true }, z: Number.isFinite(element.hauteur_mm) ? element.hauteur_mm : null }];
  }
  if (element.type !== "cordon" || !Array.isArray(element.chemin) || element.chemin.length < 2) return [];
  if (element.forme === "courbe") {
    const { points_cles: k, ferme } = element.params;
    return k.map((p, i) => {
      const [u, v] = pointSurChemin(k, ferme, i);
      return { u, v, f: projeterSurChemin(element.chemin, u, v).f, ref: { index: i }, z: Number.isFinite(p.h_mm) ? p.h_mm : null };
    });
  }
  const total = longueurChemin(element.chemin), reperes = (element.profil_h && element.profil_h.reperes) || [];
  return fractionsDe(element).map((f) => {
    const [u, v] = pointAFraction(element.chemin, f, total);
    const r = reperes.find(([g]) => Math.abs(g - f) <= TOLERANCE_F);
    return { u, v, f, ref: { f }, z: r ? r[1] : null };
  });
}

// Enregistre le Z lu sur le robot pour un arrêt (une étape d'annulation).
export function enregistrerZ(projet, element, arret, h_mm) {
  if (arret.ref.point) projet.modifierElement(element.id, { hauteur_mm: h_mm });
  else projet.marquerZ(element.id, arret.ref, h_mm);
}

// Raison pour laquelle le robot ne peut pas venir (null = il peut). `etat` = état du store ; `calibre` = plateau calibré ;
// `zoneLibre` = case « Area clear, hand on the emergency stop » cochée (comme pour le pavé : rien ne bouge sans elle).
export function raisonBloquee(etat, calibre, zoneLibre) {
  const r = etat && etat.robot;
  if (!r || !r.connecte) return "Robot not connected (Bench › Start-up).";
  if (!r.arme) return "Robot not armed (Bench › Start-up).";
  if (r.execution) return "Robot busy: wait for the current move to finish.";
  if (!calibre) return "Table not calibrated (Bench › Calibration).";
  if (!zoneLibre) return "Tick “Area clear” to let the robot move.";
  return null;
}

// L'assistant se ferme en mode démo ou quand l'élément n'est plus sélectionné (autre sélection, élément supprimé).
// Une pièce posée ne le ferme PAS : les hauteurs enregistrées sont mesurées au-dessus de la pièce et le serveur les
// applique point par point (`preparer_hauteurs`). L'ancienne règle (fermer dès qu'une pièce est posée) datait du modèle à
// Z0 du 2026-12-03 et rendait « Check with robot » inopérant sur une pièce.
export function assistantAFermer({ demo, selection, assistantId }) {
  return !!demo || selection !== assistantId;
}

// Raison propre à l'assistant : en plus des conditions du robot, une pièce 3D doit avoir sa position vérifiée au robot
// (Part › Check position with robot) — sinon la surface virtuelle peut ne pas être sous la pointe et la descente la heurter.
export function raisonAssistant(etat, calibre, zoneLibre, piece) {
  const r = raisonBloquee(etat, calibre, zoneLibre);
  if (r) return r;
  if (piece && !piece.verifiee) return "Check the part position with the robot first (Part › Check position with robot).";
  return null;
}

// /api/aller-a est NON bloquant (action de fond côté serveur) : on relit l'état jusqu'à la fin du mouvement.
// `lire()` renvoie GET /robot/etat ({ execution: { en_cours, erreur } }). Résultat : { ok, erreur }.
export async function attendreFinMouvement(lire, { delaiMs = 400, maxEssais = 150 } = {}) {
  for (let i = 0; i < maxEssais; i++) {
    const ex = ((await lire()) || {}).execution || {};
    if (!ex.en_cours) return ex.erreur ? { ok: false, erreur: ex.erreur } : { ok: true, erreur: null };
    if (delaiMs) await new Promise((r) => setTimeout(r, delaiMs));
  }
  return { ok: false, erreur: "The robot is still moving: wait, then press Go to point again." };
}

// « Save Z here » n'a de sens qu'au point où le robot est ARRIVÉ, et si ce point n'a pas bougé depuis (élément déplacé,
// Ctrl+Z…) : sinon on enregistrerait le Z d'un autre endroit.
export function peutEnregistrer(arrive, index, arret) {
  return !!arrive && !!arret && arrive.index === index && Math.hypot(arrive.u - arret.u, arrive.v - arret.v) < 0.01;
}

// ---------------------------------------------------------------- DOM
// Remplace le panneau tant qu'il est ouvert. Rien ne bouge sans appui : Go to point, Previous et Next amènent le robot
// au-dessus de l'arrêt, au Z de déplacement (le serveur remonte d'abord la pointe) ; le pavé ne fait bouger qu'en Z.
export function monterAssistant(conteneur, { store, appeler, projet, id, getCalibre, onArret = () => {}, onFermer = () => {} }) {
  let index = 0, enCours = false, demonte = false, arrive = null;     // arrive = { index, u, v } du dernier mouvement réussi
  const element = () => projet.etat().elements.find((x) => x.id === id) || null;
  const racine = el("div", "bloc assistant");
  const titre = el("h4", "");
  const bFermer = el("button", "btn sm", "✕ Close"); bFermer.type = "button"; bFermer.setAttribute("aria-label", "Close the height check");
  const entete = el("div", "entete-el"); entete.append(titre, bFermer);
  const numero = el("div", "point-titre");
  const bPrec = el("button", "btn sm", "‹ Previous"), bSuiv = el("button", "btn sm", "Next ›"), bAller = el("button", "btn", "Go to point");
  for (const b of [bPrec, bSuiv, bAller]) b.type = "button";
  bPrec.title = "The robot moves to the previous point"; bSuiv.title = "The robot moves to the next point";
  bAller.title = "The robot comes above this point at travel height, then goes down to the dispense height";
  const nav = el("div", "rangee nav-assistant"); nav.append(bPrec, bSuiv);
  const msg = el("div", "alerte"); msg.hidden = true; msg.setAttribute("role", "status");
  const zonePave = el("div", "zone-pave");
  const bEnregistrer = el("button", "btn", "Save height here"); bEnregistrer.type = "button";
  bEnregistrer.title = "Store how high the tip is at this point";
  const etatZ = el("div", "resume-z");
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 240 70"); svg.setAttribute("class", "graphe-z"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Height along the path");
  racine.append(entete, numero, nav, bAller, msg, el("h5", "", "Height"), zonePave, bEnregistrer, etatZ, svg);
  conteneur.append(racine);
  const pave = monterPave(zonePave, { store, axes: "z", pas: PAS_PIECE_MM });
  racine.insertBefore(pave.caseZone, nav);                 // la case de sécurité en tête : elle autorise Go, Previous, Next ET le pavé
  pave.caseZone.addEventListener("change", () => rendre());

  function montrer(texte, genre = "ok") { msg.hidden = !texte; msg.textContent = texte || ""; msg.className = "alerte " + genre; }

  async function aller(i) {
    const e = element(), arrets = arretsAssistant(e);
    if (!arrets[i] || enCours) return;
    index = i; arrive = null; onArret(index);
    const raison = raisonAssistant(store.courant(), getCalibre(), pave.zoneLibre(), projet.etat().piece);
    if (raison) { montrer(raison, "warn"); rendre(); return; }
    const cible = arrets[i];
    enCours = true; montrer("The robot is moving above the point…", "warn"); rendre();
    try {
      const etat = projet.etat(), surface = surfaceEnvoyee(etat);
      // au-dessus du point à la hauteur de déplacement (XY à l'abri), puis descente verticale à la hauteur de dépôt calculée
      const h = cible.z !== null ? cible.z : reglagesEffectifs(e, etat.recette).hauteur_mm;
      for (const corps of [{ hauteur_deplacement_mm: etat.recette.hauteur_deplacement_mm }, { hauteur_mm: h }]) {
        await appeler("/api/aller-a", { methode: "POST", corps: { u: cible.u, v: cible.v, ...surface, ...corps } });
        const fin = await attendreFinMouvement(() => appeler("/robot/etat"));
        if (demonte) return;
        if (!fin.ok) throw new Error(fin.erreur);
      }
      arrive = { index: i, u: cible.u, v: cible.v };
      montrer(`At ${decimale(h, 1)} mm above ${surfaceNommee(etat)}. Check the tip; adjust with the pad if needed, then save.`);
    } catch (err) { if (!demonte) montrer(err.message || String(err), "err"); }
    finally { enCours = false; if (!demonte) rendre(); }
  }

  async function enregistrer() {
    const e = element(), a = arretsAssistant(e)[index];
    if (!a || enCours) return;
    if (!peutEnregistrer(arrive, index, a)) { montrer("Bring the robot to this point first (Go to point).", "warn"); rendre(); return; }
    try {
      const lu = await appeler("/api/hauteur-pointe", { methode: "POST", corps: surfaceEnvoyee(projet.etat()) });
      if (demonte) return;
      if (!(lu.hauteur_mm >= 0.2)) throw new Error(`The tip is ${decimale(lu.hauteur_mm, 2)} mm above ${surfaceNommee(projet.etat())}: raise it a little before saving.`);
      if (lu.hauteur_mm > 100) throw new Error(`The tip is ${decimale(lu.hauteur_mm, 1)} mm above ${surfaceNommee(projet.etat())}: lower it (100 mm at most).`);
      enregistrerZ(projet, e, a, lu.hauteur_mm);
      const n = arretsAssistant(element()).length;
      montrer(index < n - 1 ? `${decimale(lu.hauteur_mm, 2)} mm saved. Next point when ready.` : `${decimale(lu.hauteur_mm, 2)} mm saved. All points done: close to finish.`);
    } catch (err) { if (!demonte) montrer(err.message || String(err), "err"); }
    if (!demonte) rendre();
  }

  function rendre() {
    if (demonte) return;
    const e = element();
    if (!e) { onFermer(); return; }                         // élément supprimé (Ctrl+Z, Delete) : l'assistant se ferme
    const arrets = arretsAssistant(e), n = arrets.length;
    index = Math.min(index, Math.max(0, n - 1));
    const a = arrets[index];
    titre.textContent = `Check with robot · ${nomElement(e)}`;
    numero.textContent = n > 1 ? `Point ${index + 1} / ${n}` : "Point";
    const raison = raisonAssistant(store.courant(), getCalibre(), pave.zoneLibre(), projet.etat().piece);
    const ici = peutEnregistrer(arrive, index, a);
    bEnregistrer.disabled = enCours || !ici;
    bPrec.disabled = enCours || index <= 0 || !!raison;
    bSuiv.disabled = enCours || index >= n - 1 || !!raison;
    bAller.disabled = enCours || !!raison;
    nav.hidden = n <= 1;
    if (!enCours && (msg.hidden || msg.classList.contains("warn"))) montrer(raison || "", "warn");
    const enregistre = a && a.z !== null;
    etatZ.textContent = enregistre ? `Saved: ${decimale(a.z, 2)} mm above ${surfaceNommee(projet.etat())}` : "Not saved yet (uses the dispense height).";
    bEnregistrer.className = enregistre || !ici ? "btn" : "btn pri";
    bSuiv.className = enregistre && index < n - 1 ? "btn pri" : "btn sm";
    bAller.className = ici ? "btn" : "btn pri";
    const faits = arrets.filter((x) => x.z !== null);
    const montrerSvg = e.type === "cordon" && faits.length > 0;
    svg.toggleAttribute("hidden", !montrerSvg);
    if (montrerSvg) dessinerProfilZ(svg, courbeZ(e, projet.etat().recette), faits);
    onArret(index);
  }

  bFermer.addEventListener("click", () => onFermer());
  bPrec.addEventListener("click", () => aller(index - 1));
  bSuiv.addEventListener("click", () => aller(index + 1));
  bAller.addEventListener("click", () => aller(index));
  bEnregistrer.addEventListener("click", enregistrer);
  rendre();
  return {
    rendre,
    index: () => index,
    demonter() { demonte = true; pave.demonter(); racine.remove(); },
  };
}

const creerSvg = (nom, attrs) => { const n = document.createElementNS("http://www.w3.org/2000/svg", nom); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
// Mini-profil de hauteur : Z croissant vers le BAS (la pointe descend quand Z augmente), points enregistrés marqués.
export function dessinerProfilZ(svg, courbe, faits) {
  svg.replaceChildren();
  if (!courbe || !courbe.length) return;
  const zs = courbe.map(([, z]) => z).concat(faits.map((a) => a.z));
  const mini = Math.min(...zs), maxi = Math.max(...zs), marge = Math.max(1, (maxi - mini) * 0.15), haut = mini - marge, bas = maxi + marge;
  const X = (f) => 10 + f * 220, Y = (z) => 6 + ((z - haut) / (bas - haut)) * 50;
  svg.append(creerSvg("path", { d: courbe.map(([f, z], i) => `${i ? "L" : "M"}${X(f).toFixed(1)} ${Y(z).toFixed(1)}`).join(""), class: "courbe-z" }));
  for (const a of faits) {
    svg.append(creerSvg("circle", { cx: X(a.f), cy: Y(a.z), r: 3.5, class: "repere-z" }));
    const t = creerSvg("text", { x: X(a.f), y: 68, class: "etiquette-z", "text-anchor": "middle" }); t.textContent = decimale(a.z, 1); svg.append(t);
  }
}
