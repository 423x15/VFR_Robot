// Écran Manuel : JOG (clavier + pavé tactile), doseur, touches réglables. Toute la logique de messages est dans
// pages/manuel/pilote.js ; les règles de sécurité restent côté serveur (chien de garde, limites de durée).
import { el } from "../dom.js";
import { decimale } from "../format.js";
import { creerPilote } from "./manuel/pilote.js";
import { creerLiaison } from "./manuel/liaison.js";
import { ajuster, borner, formater, debitInitial } from "./manuel/debit.js";
import { libelleLiaison, monterEditeur, nomTouche } from "./manuel/touches.js";
import { vuePlateau, graduations } from "./manuel/geometrie.js";

const NIVEAUX = [["Lente", 5], ["Moyenne", 7], ["Rapide", 47]];
const NS = "http://www.w3.org/2000/svg";
const robot = (axe, sens) => ({ action: "robot_continu", params: { axe, sens } });
const saisieTexte = (e) => {
  const t = e.target;
  const tag = (t.tagName || "").toUpperCase();
  return tag === "SELECT" || tag === "TEXTAREA" || (tag === "INPUT" && !["checkbox", "button"].includes(t.type));
};

export function monter(conteneur, { store, appeler }) {
  let touches = [], niveau = 1, modePas = false, pasMm = 1, debit = 3, verrouille = false;
  let liaison = null, defautDoseur = null, position = null, demonte = false;
  const limites = {};
  const nettoyages = [];

  const pilote = creerPilote({
    envoyer: (m) => liaison && liaison.envoyer(m),
    getNiveau: () => niveau, getPasMm: () => pasMm, getModePas: () => modePas, getDebit: () => debit,
    onDebit: (d) => { debit = ajuster(debit, d); afficherDebit(); },
    onNiveauSuivant: () => { niveau = (niveau + 1) % 3; afficherSegments(); },
    onPasSuivant: () => { modePas = !modePas; afficherSegments(); },
    onChange: (e) => { verrouille = e.verrouille; allumerPave(e.liaisons); majEtatCommandes(); },
  });

  // ---------------------------------------------------------------- DOM
  const racine = el("div", "manuel");
  const zone = el("div", "zone"), plateau = el("div", "plateau");
  const svg = document.createElementNS(NS, "svg");
  plateau.append(svg);
  const posGrande = el("div", "pos-big");
  const valeurs = {};
  for (const a of ["X", "Y", "Z"]) { const d = el("div"); d.append(el("span", "", a)); valeurs[a] = el("b", "", "—"); d.append(valeurs[a]); posGrande.append(d); }
  const infos = el("div", "info"); const puceTaille = el("span", "chip"), puceSource = el("span", "chip");
  infos.append(puceTaille, puceSource);
  const cadre = el("div", "cadre"); cadre.append(plateau);
  zone.append(cadre, posGrande, infos);

  const panneau = el("aside", "panneau");
  const bloc = (titre) => { const b = el("div", "bloc"); b.append(el("h4", "", titre)); panneau.append(b); return b; };

  const bSec = bloc("Sécurité");
  const cote = el("label", "securite"); const zoneLibre = el("input"); zoneLibre.type = "checkbox";
  cote.append(zoneLibre, el("span", "", "Zone dégagée, main sur l'arrêt d'urgence"));
  const infoSec = el("div", "alerte warn");
  bSec.append(cote, infoSec);

  const bDep = bloc("Déplacement");
  const touchesPave = [];
  function toucheEcran(grand, petit, liaisonAction, classe = "touche") {
    const b = el("button", classe); b.type = "button";
    b.append(grand); if (petit) b.append(el("small", "", petit));
    b.liaison = liaisonAction;
    const id = "pave:" + (petit || grand);
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); pilote.presser(id, liaisonAction); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => pilote.relacher(id));
    b.addEventListener("contextmenu", (e) => e.preventDefault());
    touchesPave.push(b);
    return b;
  }
  const pave = el("div", "pad");
  pave.append(el("div"), toucheEcran("↑", "X−", robot("X", -1)), el("div"),
    toucheEcran("←", "Y−", robot("Y", -1)), toucheEcran("↓", "X+", robot("X", 1)), toucheEcran("→", "Y+", robot("Y", 1)));
  const paveZ = el("div", "pad-z");
  paveZ.append(toucheEcran("Z + (descendre)", "", robot("Z", 1)), toucheEcran("Z − (monter)", "", robot("Z", -1)));
  const segVitesse = el("div", "seg"), segMode = el("div", "seg");
  const champPas = el("input", "val"); champPas.type = "number"; champPas.min = "0.1"; champPas.max = "50"; champPas.step = "0.1"; champPas.value = "1";
  champPas.style.cssText = "width:90px;min-height:44px";
  const lignePas = el("div", "champ"); lignePas.append(el("label", "", "Pas"));
  const droite = el("div"); droite.style.cssText = "display:flex;align-items:center"; droite.append(champPas, el("span", "unite", "mm")); lignePas.append(droite);
  bDep.append(pave, paveZ, el("div", "hint", "Vitesse"), segVitesse, el("div", "hint", "Mode"), segMode, lignePas);

  const bDos = bloc("Doseur");
  const gros = el("div", "gros"); const grosVal = el("span"); gros.append(grosVal, el("small", "", "V · débit"));
  const moins = el("button", "", "−"), plus = el("button", "", "+"); moins.type = plus.type = "button";
  moins.addEventListener("click", () => { debit = ajuster(debit, -1); afficherDebit(); });
  plus.addEventListener("click", () => { debit = ajuster(debit, 1); afficherDebit(); });
  const ligneDebit = el("div", "debit"); ligneDebit.append(moins, gros, plus);
  const dos = el("div", "dos");
  const btnStart = el("button", "btn go"), btnStop = el("button", "btn"), btnRetrait = el("button", "btn"), btnMaintenir = el("button", "btn large");
  for (const b of [btnStart, btnStop, btnRetrait, btnMaintenir]) b.type = "button";
  btnStart.append("Start dosage "); btnStop.append("Stop "); btnRetrait.append("Retrait "); btnMaintenir.textContent = "Maintenir le dosage (appui maintenu)";
  const kbdBouton = (b, code) => { const k = el("kbd", "", "?"); k.dataset.action = code; b.append(k); return k; };
  const kStart = kbdBouton(btnStart, "dosage_start"), kStop = kbdBouton(btnStop, "dosage_stop"), kRetrait = kbdBouton(btnRetrait, "doseur_retrait");
  dos.append(btnStart, btnStop, btnRetrait, btnMaintenir);
  const alerteDoseur = el("div", "alerte ok"); const btnAcquitter = el("button", "btn sm", "Acquitter le défaut"); btnAcquitter.type = "button";
  const alerteTexte = el("span"); alerteDoseur.append(alerteTexte);
  const msgErreur = el("div", "alerte err"); msgErreur.style.display = "none";
  bDos.append(ligneDebit, dos, alerteDoseur, btnAcquitter, msgErreur);

  function allumerPave(liaisons) {
    const tenues = liaisons || [];
    for (const b of touchesPave) {
      const l = b.liaison.params;
      b.classList.toggle("on", tenues.some((t) => t.action === "robot_continu" && t.params.axe === l.axe && t.params.sens === l.sens));
    }
  }

  const bTch = bloc("Touches");
  bTch.style.borderBottom = "0";
  const table = el("table"); const btnEditer = el("button", "btn sm", "Modifier les touches"); btnEditer.type = "button"; btnEditer.style.cssText = "margin-top:12px;width:100%";
  const zoneEditeur = el("div");
  bTch.append(table, btnEditer, zoneEditeur);

  const liaisonEtat = el("div", "alerte err"); liaisonEtat.style.display = "none";
  const btnReconnecter = el("button", "btn sm", "Reconnecter"); btnReconnecter.type = "button";
  liaisonEtat.append(el("span", "", "Liaison fermée — le robot et le doseur sont arrêtés. "), btnReconnecter);
  bSec.append(liaisonEtat);

  racine.append(zone, panneau);
  conteneur.replaceChildren(racine);

  // ---------------------------------------------------------------- affichage
  function afficherDebit() { grosVal.textContent = formater(debit); }
  function afficherSegments() {
    segVitesse.replaceChildren(...NIVEAUX.map(([nom, v], i) => {
      const b = el("button", i === niveau ? "on" : "", `${nom} · ${v} mm/s`); b.type = "button";
      b.addEventListener("click", () => { niveau = i; afficherSegments(); }); return b;
    }));
    segMode.replaceChildren(...[["Continu", false], ["Pas à pas", true]].map(([nom, pas]) => {
      const b = el("button", modePas === pas ? "on" : "", pas ? `${nom} · ${decimale(pasMm).replace(",0", "")} mm` : nom); b.type = "button";
      b.addEventListener("click", () => { modePas = pas; afficherSegments(); }); return b;
    }));
    lignePas.style.display = modePas ? "" : "none";
  }
  function afficherTouches() {
    table.replaceChildren();
    const tete = el("tr"); tete.append(el("th", "", "Action"), el("th", "", "Touche")); table.append(tete);
    const code = (a) => (touches.find((x) => x.action === a) || {}).touche;
    const lignes = [["Start dosage", ["dosage_start"]], ["Stop dosage", ["dosage_stop"]], ["Maintenir le dosage", ["doseur_maintenu"]],
      ["Débit + / −", ["debit_plus", "debit_moins"]], ["Retrait", ["doseur_retrait"]]];
    for (const [nom, actions] of lignes) {
      const tr = el("tr"); const c2 = el("td");
      c2.append(...actions.flatMap((a, i) => [...(i ? [" "] : []), el("kbd", "", code(a) ? nomTouche(code(a)) : "—")]));
      tr.append(el("td", "", nom), c2); table.append(tr);
    }
    for (const k of [kStart, kStop, kRetrait]) {
      const t = touches.find((x) => x.action === k.dataset.action);
      k.textContent = t ? nomTouche(t.touche) : "—";
    }
  }
  function noeud(nom, attrs, texte) {
    const n = document.createElementNS(NS, nom);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (texte !== undefined) n.textContent = texte;
    return n;
  }
  function dessinerPlateau(calibration) {
    const { vue, polygone, point } = vuePlateau({ limites, calibration, position });
    plateau.style.aspectRatio = `${vue.w} / ${vue.h}`;
    svg.setAttribute("viewBox", `${vue.x} ${vue.y} ${vue.w} ${vue.h}`);
    svg.replaceChildren();
    svg.append(noeud("rect", { x: vue.x, y: vue.y, width: vue.w, height: vue.h, class: "fond" }));
    for (let v = vue.x; v <= vue.x + vue.w; v += 20) svg.append(noeud("line", { x1: v, y1: vue.y, x2: v, y2: vue.y + vue.h, class: v % 100 === 0 ? "g2" : "g1" }));
    for (let v = vue.y; v <= vue.y + vue.h; v += 20) svg.append(noeud("line", { x1: vue.x, y1: v, x2: vue.x + vue.w, y2: v, class: v % 100 === 0 ? "g2" : "g1" }));
    const g = graduations(limites, 50);
    for (const v of g.horizontales) svg.append(noeud("text", { x: v + 2, y: vue.y + vue.h - 3, class: "ax" }, String(v)));
    for (const v of g.verticales) svg.append(noeud("text", { x: vue.x + 2, y: v - 2, class: "ax" }, String(v)));
    if (polygone) svg.append(noeud("polygon", { class: "calib", points: polygone.map((c) => c.join(",")).join(" ") }));
    if (point) {
      const [cx, cy] = point;
      svg.append(noeud("g", { class: "rob" }));
      const rob = svg.lastChild;
      rob.append(noeud("circle", { cx, cy, r: 7 }), noeud("path", { d: `M${cx - 16} ${cy}h32M${cx} ${cy - 16}v32` }));
    }
    const taille = calibration ? `${decimale(calibration.largeur_mm)} × ${decimale(calibration.profondeur_mm)}` : `${decimale(vue.w)} × ${decimale(vue.h)}`;
    puceTaille.textContent = (calibration ? "Plateau " : "Course ") + taille + " mm";
    puceSource.textContent = point ? "Position lue sur le robot" : "Position indisponible";
  }
  let calibrationCourante = null;
  function majPosition(p) {
    position = p;
    const ok = p && Number.isFinite(p.x_mm);
    valeurs.X.textContent = ok ? decimale(p.x_mm) : "—"; valeurs.Y.textContent = ok ? decimale(p.y_mm) : "—"; valeurs.Z.textContent = ok ? decimale(p.z_mm) : "—";
    dessinerPlateau(calibrationCourante);
  }

  // ---------------------------------------------------------------- autorisation
  const etatStore = () => store.courant();
  function autorise() {
    const e = etatStore();
    return zoneLibre.checked && !!(e && e.robot.connecte && e.robot.arme) && !!(liaison && liaison.ouverte());
  }
  function majEtatCommandes() {
    const ok = autorise();
    const e = etatStore();
    const defaut = !!defautDoseur || !!(e && e.doseur.defaut);
    const doseurOk = ok && !defaut && !!(e && e.doseur.connecte);
    pilote.activer(ok);
    for (const b of touchesPave) b.disabled = !ok;
    moins.disabled = plus.disabled = pilote.dosageEnCours();
    btnStart.disabled = !doseurOk || verrouille; btnMaintenir.disabled = !doseurOk || verrouille;
    btnRetrait.disabled = !doseurOk || verrouille; btnStop.disabled = !(liaison && liaison.ouverte());
    infoSec.style.display = "";
    if (!e || !e.robot.connecte) { infoSec.className = "alerte warn"; infoSec.textContent = "Robot non connecté : voir Banc › Mise en route."; }
    else if (!e.robot.arme) { infoSec.className = "alerte warn"; infoSec.textContent = "Robot non armé : voir Banc › Mise en route."; }
    else if (!zoneLibre.checked) { infoSec.className = "alerte warn"; infoSec.textContent = "Cocher la case pour autoriser les mouvements."; }
    else if (e.robot.simule) { infoSec.className = "alerte warn"; infoSec.textContent = "Robot simulé : aucun mouvement réel."; }
    else { infoSec.className = "alerte ok"; infoSec.textContent = "Mouvements autorisés."; }
    const texteDefaut = defautDoseur || (e && e.doseur.defaut ? "Défaut doseur" : null);
    alerteDoseur.className = "alerte " + (texteDefaut ? "err" : "ok");
    alerteTexte.textContent = texteDefaut || (e && e.doseur.connecte ? "Aucun défaut doseur" : "Doseur non connecté");
    btnAcquitter.style.display = texteDefaut ? "" : "none";
  }
  const erreur = (t) => { msgErreur.textContent = t || ""; msgErreur.style.display = t ? "" : "none"; };

  // ---------------------------------------------------------------- liaison
  function connecter() {
    const url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/manuel";
    liaison = creerLiaison({
      url,
      onOuverte: () => { liaisonEtat.style.display = "none"; majEtatCommandes(); },
      onFermee: () => { pilote.toutArreter(); if (!demonte) { liaisonEtat.style.display = ""; majEtatCommandes(); } },
      onErreur: (t) => erreur(t),
      onEtat: (m) => {
        majPosition(m.position);
        pilote.synchroniser(m.doseur !== null && m.doseur !== undefined);
        defautDoseur = m.defaut_doseur || null;
        if (m.erreur) erreur(m.erreur);
        majEtatCommandes();
      },
    });
  }
  btnReconnecter.addEventListener("click", () => { erreur(""); connecter(); });

  // ---------------------------------------------------------------- actions
  zoneLibre.addEventListener("change", majEtatCommandes);
  const unStore = store.abonner(majEtatCommandes);
  nettoyages.push(unStore);
  const lier = (b, id, liaisonAction) => {
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); pilote.presser(id, liaisonAction); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => pilote.relacher(id));
  };
  btnStart.addEventListener("click", () => { pilote.presser("btn:start", { action: "dosage_start", params: {} }); pilote.relacher("btn:start"); });
  btnRetrait.addEventListener("click", () => { pilote.presser("btn:retrait", { action: "doseur_retrait", params: {} }); pilote.relacher("btn:retrait"); });
  btnStop.addEventListener("click", () => {
    if (autorise()) { pilote.presser("btn:stop", { action: "dosage_stop", params: {} }); pilote.relacher("btn:stop"); }
    if (liaison) liaison.envoyer({ type: "doseur_stop" });                 // Stop marche même sans autorisation
  });
  lier(btnMaintenir, "btn:maintenir", { action: "doseur_maintenu", params: {} });
  btnAcquitter.addEventListener("click", async () => {
    try { await appeler("/doseur/acquitter", { methode: "POST" }); erreur(""); } catch (e) { erreur(e.message); }
  });
  champPas.addEventListener("change", () => { const v = parseFloat(champPas.value); pasMm = Number.isFinite(v) && v >= 0.1 && v <= 50 ? v : 1; champPas.value = String(pasMm); afficherSegments(); });

  let editeur = null;
  btnEditer.addEventListener("click", () => {
    if (editeur) { editeur(); editeur = null; btnEditer.textContent = "Modifier les touches"; return; }
    btnEditer.textContent = "Fermer l'éditeur";
    editeur = monterEditeur(zoneEditeur, {
      getTouches: () => touches, setTouches: (t) => { touches = t; afficherTouches(); }, appeler,
      pause: (p) => { if (p) pilote.activer(false); else majEtatCommandes(); },
    });
  });

  // ---------------------------------------------------------------- clavier et sécurités du navigateur
  const surKeydown = (e) => {
    if (e.code === "Escape") { pilote.toutArreter(); return; }
    if (e.repeat || saisieTexte(e)) return;
    const l = touches.find((t) => t.touche === e.code);
    if (!l) return;
    e.preventDefault();
    pilote.presser(e.code, l, e.shiftKey);
  };
  const surKeyup = (e) => pilote.relacher(e.code);
  const toutArreter = () => pilote.toutArreter();
  const surVisibilite = () => { if (document.hidden) pilote.toutArreter(); };
  window.addEventListener("keydown", surKeydown); window.addEventListener("keyup", surKeyup);
  window.addEventListener("blur", toutArreter); window.addEventListener("pagehide", toutArreter);
  document.addEventListener("visibilitychange", surVisibilite);
  const battement = setInterval(() => { if (pilote.battementNecessaire() && liaison) liaison.envoyer({ type: "battement" }); }, 50);

  // ---------------------------------------------------------------- démarrage
  afficherSegments(); afficherDebit(); afficherTouches(); majPosition(null); majEtatCommandes();
  (async () => {
    try {
      const cfg = await appeler("/api/config");
      if (demonte) return;
      touches = cfg.touches || []; Object.assign(limites, cfg.limites_robot || {}); calibrationCourante = cfg.calibration || null;
      debit = debitInitial(etatStore(), touches);
      afficherTouches(); afficherDebit(); dessinerPlateau(calibrationCourante);
    } catch (e) { erreur(e.message); }
  })();
  connecter();

  return () => {
    demonte = true;
    pilote.toutArreter();
    if (liaison) liaison.fermer();
    if (editeur) editeur();
    clearInterval(battement);
    for (const n of nettoyages) n();
    window.removeEventListener("keydown", surKeydown); window.removeEventListener("keyup", surKeyup);
    window.removeEventListener("blur", toutArreter); window.removeEventListener("pagehide", toutArreter);
    document.removeEventListener("visibilitychange", surVisibilite);
    conteneur.replaceChildren();
  };
}
