// Banc › Seam ramp : régler la rampe de débit à la jonction des formes fermées sur des cercles d'essai. On lance un
// cercle, on dit ce qu'on voit, la rampe s'ajuste (et s'enregistre aussitôt), on relance.
import { el, champNombre } from "../../dom.js";
import { creerProjet } from "../atelier/projet.js";
import { recetteInitiale } from "../atelier/modele.js";
import { cheminCercle } from "../atelier/formes.js";
import { construireRequete, etatBoutons } from "../atelier/execution.js";
import { recouvrementEffectif } from "../atelier/recouvrement.js";
import { traceRampe } from "../atelier/graphe.js";
import { plateauDepuisConfig } from "../atelier/plateau.js";

const DEFAUT = { longueur_mm: 30, courbure: 0 };
const RAYON_DEFAUT_MM = 40;               // tour de 250 mm : le recouvrement peut aller jusqu'à 63 mm
const ECART_CERCLES_MM = 15, MARGE_MM = 10;
const DELAI_CONFIRMATION_MS = 4000;
const NS = "http://www.w3.org/2000/svg";

// Réponse de l'opérateur -> nouveau réglage et explication.
export function ajuster(reglage, constat) {
  const { longueur_mm: l, courbure: k } = reglage;
  if (constat === "manque") {
    return k >= 4 ? { reglage, message: "Already at the maximum amount of material. Check the flow and the height instead." }
      : { reglage: { longueur_mm: l, courbure: k + 1 }, message: "Curve bulges more: more material at the joint. Run another circle to check." };
  }
  if (constat === "bourrelet") {
    return k <= -4 ? { reglage, message: "Already at the maximum reduction. Check the flow and the height instead." }
      : { reglage: { longueur_mm: l, courbure: k - 1 }, message: "Curve sags more: less material at the joint. Run another circle to check." };
  }
  if (constat === "visible") {
    return l >= 100 ? { reglage, message: "The overlap is already at its maximum length (100 mm)." }
      : { reglage: { longueur_mm: Math.min(100, l + 10), courbure: k }, message: `Longer ramp: the transition is now spread over ${Math.min(100, l + 10)} mm. Run another circle to check.` };
  }
  return { reglage, message: "Saved: every recipe now uses this ramp." };
}

// Place du n-ième cercle d'essai (n depuis 0) : en grille, à côté du précédent. `plein` : le plateau est rempli, on
// recommence à la première place. null si le cercle ne tient pas.
export function positionEssai(n, plateau, rayon) {
  const marge = rayon + MARGE_MM, pas = 2 * rayon + ECART_CERCLES_MM;
  if (2 * marge > plateau.largeur || 2 * marge > plateau.profondeur) return null;
  const colonnes = Math.floor((plateau.largeur - 2 * marge) / pas) + 1, rangs = Math.floor((plateau.profondeur - 2 * marge) / pas) + 1;
  const i = n % (colonnes * rangs);
  return { u: marge + (i % colonnes) * pas, v: marge + Math.floor(i / colonnes) * pas, plein: n >= colonnes * rangs };
}

function projetEssai(config, { u, v }, rayon, debitV, epaisseurMm) {
  const projet = creerProjet({ ...recetteInitiale(config), debit_v: debitV, epaisseur_mm: epaisseurMm });
  projet.ajouter([{ type: "cordon", forme: "cercle", chemin: cheminCercle([u, v], rayon), params: { centre: [u, v], rayon } }]);
  return projet;
}

export function requeteEssai(config, centre, rayon, { sansDosage, debitV, epaisseurMm }) {
  return construireRequete(projetEssai(config, centre, rayon, debitV, epaisseurMm).etat(), { sansDosage });
}

let prochain = 0;                          // numéro du prochain cercle : gardé quand on change d'écran

export function monter(conteneur, { appeler, store }) {
  let config = null, reglage = { ...DEFAUT }, envoi = false, confirmer = false, minuteur = null, flux = null, demonte = false;

  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Seam ramp"), el("p", "hint",
    "On closed shapes the flow ramps up, goes around, then ramps down over the same spot. Tune it here: run a test circle, look at the joint, and say what you see."));
  const section = (titre, ...contenu) => { const s = el("section", "bloc-reglages"); s.append(el("h4", "", titre), ...contenu); return s; };
  const bouton = (libelle, classe = "btn sm") => { const b = el("button", classe, libelle); b.type = "button"; return b; };
  const rangee = (...n) => { const r = el("div", "rangee-jonction"); r.append(...n); return r; };

  const rayon = champNombre("Circle radius", RAYON_DEFAUT_MM, "mm", "5");
  const debit = champNombre("Flow", "", "V", "0.1");
  const epaisseur = champNombre("Plate thickness", 0, "mm", "0.5");
  const zone = el("input"); zone.type = "checkbox";
  const securite = el("label", "securite"); securite.append(zone, el("span", "", "Area clear, hand on the emergency stop"));
  const bEssai = bouton("Dry run"), bLancer = bouton("Run test circle", "btn sm pri"), bPlaque = bouton("New plate");
  bPlaque.title = "Start again at the first spot";
  const place = el("p", "hint"), etat = el("div", "alerte"); etat.hidden = true;

  const reponses = [["manque", "Gap or thin spot"], ["bourrelet", "Bump or blob"], ["visible", "Transition still visible"], ["propre", "Looks clean"]]
    .map(([constat, libelle]) => { const b = bouton(libelle); b.addEventListener("click", () => repondre(constat)); return b; });

  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 320 150"); svg.setAttribute("class", "courbe-jonction");
  svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Shape of the flow ramp");
  const resume = el("p", ""), explication = el("p", "hint");
  const bDefaut = bouton("Reset to default");

  carte.append(
    section("1. Run a test circle", rayon.ligne, debit.ligne, epaisseur.ligne, securite, rangee(bEssai, bLancer, bPlaque), place, etat),
    section("2. What do you see at the joint?", rangee(...reponses), svg, resume, explication, rangee(bDefaut)));
  conteneur.replaceChildren(carte);

  const nombre = (c) => parseFloat(c.champ.value);
  const plateau = () => plateauDepuisConfig(config);
  const centre = () => positionEssai(prochain, plateau(), nombre(rayon));
  const enCours = () => { const e = store.courant(); return !!(e && (e.cordon_en_cours || e.cordon_actif)); };
  const montrer = (texte, type = "") => { etat.hidden = !texte; etat.className = `alerte ${type}`; etat.textContent = texte || ""; };

  function raisonSaisie() {
    if (!config) return "Loading…";
    if (!(nombre(rayon) >= 5)) return "The radius must be at least 5 mm";
    if (!(nombre(debit) > 0 && nombre(debit) <= 10)) return "The flow must be between 0 and 10 V";
    if (!(nombre(epaisseur) >= 0 && nombre(epaisseur) <= 100)) return "The plate thickness must be between 0 and 100 mm";
    if (!centre()) return "This circle does not fit on the table: use a smaller radius";
    return null;
  }

  function dessiner() {
    const trait = (points, classe) => {
      const p = document.createElementNS(NS, "polyline");
      p.setAttribute("points", points.map(([t, w]) => `${(30 + 270 * t).toFixed(1)},${(125 - 100 * w).toFixed(1)}`).join(" "));
      p.setAttribute("class", classe); return p;
    };
    svg.replaceChildren(trait([[0, 1.1], [0, 0], [1, 0]], "axe"), trait([[0, 0], [1, 1]], "droite"), trait(traceRampe(reglage.courbure, 1, 40), "rampe"));
    const forme = reglage.courbure === 0 ? "straight" : reglage.courbure > 0 ? `+${reglage.courbure} (more material)` : `${reglage.courbure} (less material)`;
    resume.textContent = `Overlap ${reglage.longueur_mm} mm · shape ${forme}. Dashed line: straight.`;
  }

  function rendre() {
    const saisie = raisonSaisie();
    const c = saisie ? null : centre();
    if (c) {
      const effectif = recouvrementEffectif(projetEssai(config, c, nombre(rayon), nombre(debit), 0).etat().elements[0], { jonction_mm: reglage.longueur_mm });
      place.textContent = `Next: circle no. ${prochain + 1}, centre at ${Math.round(c.u)} × ${Math.round(c.v)} mm.` +
        (c.plein ? " The table is full: put a clean plate, then press New plate." : "") +
        (effectif < reglage.longueur_mm - 0.5 ? ` This circle limits the overlap to ${Math.round(effectif)} mm: use a bigger radius.` : "");
    } else place.textContent = "";
    const b = etatBoutons({ etatServeur: store.courant(), nbElements: 1, zoneDegagee: zone.checked, enCours: enCours() || envoi,
      calibre: !!(config && plateau().calibre), zeroManquant: !(config && config.calibration && config.calibration.plan_z) });
    const raison = saisie || b.lancer.raison;
    bEssai.disabled = bLancer.disabled = !!raison;
    bEssai.title = raison || "Same moves, no dispensing at all";
    bLancer.title = raison || "Dispenses one circle (confirmation required)";
    if (raison && confirmer) annulerConfirmation();
    for (const r of reponses) r.disabled = !config;
    bDefaut.disabled = !config;
  }

  function annulerConfirmation() { confirmer = false; clearTimeout(minuteur); bLancer.textContent = "Run test circle"; }
  function fermerFlux() { if (flux) { flux.close(); flux = null; } }

  async function lancer(sansDosage) {
    if (envoi || raisonSaisie()) return;
    annulerConfirmation(); envoi = true; rendre();
    const corps = requeteEssai({ ...config, jonction: reglage }, centre(), nombre(rayon), { sansDosage, debitV: nombre(debit), epaisseurMm: nombre(epaisseur) });
    fermerFlux();
    try {
      await appeler("/api/execution", { methode: "POST", corps });
    } catch (e) { envoi = false; montrer(e.message || String(e), "err"); rendre(); return; }
    envoi = false;
    montrer(sansDosage ? "Dry run in progress…" : "Dispensing the test circle…");
    flux = new EventSource("/api/events");
    flux.onmessage = (m) => {
      let e; try { e = JSON.parse(m.data); } catch (_) { return; }
      if (e.type === "fin") {
        fermerFlux();
        if (!sansDosage) prochain += 1;
        montrer(sansDosage ? "Dry run done. If the path is right, run the test circle." : "Done. Look at the joint, then answer below.", "ok");
        rendre();
      } else if (e.type === "erreur") { fermerFlux(); montrer(e.msg, "err"); rendre(); }
    };
    rendre();
  }

  async function enregistrer(nouveau, message) {
    try {
      const c = await appeler("/api/config", { methode: "PUT", corps: { jonction: nouveau } });
      if (demonte) return;
      config = c; reglage = { ...DEFAUT, ...c.jonction };
      explication.textContent = message;
    } catch (e) { explication.textContent = e.message || String(e); }
    dessiner(); rendre();
  }
  function repondre(constat) {
    const a = ajuster(reglage, constat);
    enregistrer(a.reglage, a.message);
  }

  bEssai.addEventListener("click", () => lancer(true));
  bLancer.addEventListener("click", () => {
    if (!confirmer) {
      confirmer = true; bLancer.textContent = "Confirm run";
      minuteur = setTimeout(annulerConfirmation, DELAI_CONFIRMATION_MS);
      return;
    }
    lancer(false);
  });
  bPlaque.addEventListener("click", () => { prochain = 0; rendre(); });
  bDefaut.addEventListener("click", () => enregistrer({ ...DEFAUT }, "Back to the default: straight ramp, 30 mm."));
  for (const c of [rayon, debit, epaisseur]) c.champ.addEventListener("input", () => { annulerConfirmation(); rendre(); });
  zone.addEventListener("change", () => { annulerConfirmation(); rendre(); });

  const desabonner = store.abonner(rendre);
  dessiner(); rendre();
  appeler("/api/config").then((c) => {
    if (demonte) return;
    config = c; reglage = { ...DEFAUT, ...c.jonction };
    debit.champ.value = (c.materiau && c.materiau.tension_debit_V) ?? 3;
    dessiner(); rendre();
  }).catch((e) => montrer(e.message, "err"));

  return () => { demonte = true; clearTimeout(minuteur); fermerFlux(); if (typeof desabonner === "function") desabonner(); };
}
