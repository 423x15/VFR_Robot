// Écran Manuel : JOG (clavier + pavé tactile), doseur, touches réglables. Toute la logique de messages est dans
// pages/manuel/pilote.js ; les règles de sécurité restent côté serveur (chien de garde, limites de durée).
import { el, saisieTexte } from "../dom.js";
import { decimale } from "../format.js";
import { creerPilote } from "./manuel/pilote.js";
import { creerLiaison } from "./manuel/liaison.js";
import { ajuster, borner, formater, debitInitial } from "./manuel/debit.js";
import { libelleLiaison, monterEditeur, nomTouche } from "./manuel/touches.js";
import { vuePlateau, graduations } from "./manuel/geometrie.js";
import { RAYON_SAISIE_PX, PERIODE_RAPPEL_MS, cibleRobot, cibleBornee, pointSvg, peutAttraper, creerLimiteur } from "./manuel/suivi.js";

const NIVEAUX = [["Slow", 5], ["Medium", 7], ["Fast", 47]];
const NS = "http://www.w3.org/2000/svg";
const robot = (axe, sens) => ({ action: "robot_continu", params: { axe, sens } });

export function monter(conteneur, { store, appeler }) {
  let touches = [], niveau = 1, modePas = false, pasMm = 1, debit = 3, verrouille = false;
  let liaison = null, defautDoseur = null, position = null, demonte = false;
  let suiviActif = false, glisse = null, cibleSuivi = null, rappelSuivi = null;     // suivi du stylet (point rouge tenu au doigt)
  const limiteur = creerLimiteur();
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

  const bSec = bloc("Safety");
  const cote = el("label", "securite"); const zoneLibre = el("input"); zoneLibre.type = "checkbox";
  cote.append(zoneLibre, el("span", "", "Area clear, hand on the emergency stop"));
  const infoSec = el("div", "alerte warn");
  bSec.append(cote, infoSec);

  const bDep = bloc("Movement");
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
  paveZ.append(toucheEcran("Z + (down)", "", robot("Z", 1)), toucheEcran("Z − (up)", "", robot("Z", -1)));
  const segVitesse = el("div", "seg"), segMode = el("div", "seg");
  const champPas = el("input", "val"); champPas.type = "number"; champPas.min = "0.1"; champPas.max = "50"; champPas.step = "0.1"; champPas.value = "1";
  champPas.style.cssText = "width:90px;min-height:44px";
  const lignePas = el("div", "champ"); lignePas.append(el("label", "", "Step"));
  const droite = el("div"); droite.style.cssText = "display:flex;align-items:center"; droite.append(champPas, el("span", "unite", "mm")); lignePas.append(droite);
  const btnSuivi = el("button", "btn suivi-bascule", "Stylus follow: off"); btnSuivi.type = "button";
  btnSuivi.setAttribute("aria-pressed", "false");
  const aideSuivi = el("div", "hint", "On: grab the red dot on the table and drag it with a finger or stylus. " +
    "The robot follows at constant Z, gently; release = it stops.");
  bDep.append(pave, paveZ, el("div", "hint", "Speed"), segVitesse, el("div", "hint", "Mode"), segMode, lignePas,
    el("div", "hint", "Pointer"), btnSuivi, aideSuivi);

  const bDos = bloc("Dispenser");
  const gros = el("div", "gros"); const grosVal = el("span"); gros.append(grosVal, el("small", "", "V · flow"));
  const moins = el("button", "", "−"), plus = el("button", "", "+"); moins.type = plus.type = "button";
  moins.addEventListener("click", () => { debit = ajuster(debit, -1); afficherDebit(); });
  plus.addEventListener("click", () => { debit = ajuster(debit, 1); afficherDebit(); });
  const ligneDebit = el("div", "debit"); ligneDebit.append(moins, gros, plus);
  const dos = el("div", "dos");
  const btnStart = el("button", "btn go"), btnStop = el("button", "btn"), btnRetrait = el("button", "btn"), btnMaintenir = el("button", "btn large");
  for (const b of [btnStart, btnStop, btnRetrait, btnMaintenir]) b.type = "button";
  btnStart.append("Start dispensing "); btnStop.append("Stop "); btnRetrait.append("Suck-back "); btnMaintenir.textContent = "Hold to dispense (press and hold)";
  const kbdBouton = (b, code) => { const k = el("kbd", "", "?"); k.dataset.action = code; b.append(k); return k; };
  const kStart = kbdBouton(btnStart, "dosage_start"), kStop = kbdBouton(btnStop, "dosage_stop"), kRetrait = kbdBouton(btnRetrait, "doseur_retrait");
  dos.append(btnStart, btnStop, btnRetrait, btnMaintenir);
  const alerteDoseur = el("div", "alerte ok"); const btnAcquitter = el("button", "btn sm", "Acknowledge fault"); btnAcquitter.type = "button";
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

  const bTch = bloc("Keys");
  bTch.style.borderBottom = "0";
  const table = el("table"); const btnEditer = el("button", "btn sm", "Edit keys"); btnEditer.type = "button"; btnEditer.style.cssText = "margin-top:12px;width:100%";
  const zoneEditeur = el("div");
  bTch.append(table, btnEditer, zoneEditeur);

  const liaisonEtat = el("div", "alerte err"); liaisonEtat.style.display = "none";
  const btnReconnecter = el("button", "btn sm", "Reconnect"); btnReconnecter.type = "button";
  liaisonEtat.append(el("span", "", "Link closed — the robot and the dispenser are stopped. "), btnReconnecter);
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
    segMode.replaceChildren(...[["Continuous", false], ["Step by step", true]].map(([nom, pas]) => {
      const b = el("button", modePas === pas ? "on" : "", pas ? `${nom} · ${decimale(pasMm).replace(/\.0$/, "")} mm` : nom); b.type = "button";
      b.addEventListener("click", () => { modePas = pas; afficherSegments(); }); return b;
    }));
    lignePas.style.display = modePas ? "" : "none";
  }
  function afficherTouches() {
    table.replaceChildren();
    const tete = el("tr"); tete.append(el("th", "", "Action"), el("th", "", "Key")); table.append(tete);
    const code = (a) => (touches.find((x) => x.action === a) || {}).touche;
    const lignes = [["Start dispensing", ["dosage_start"]], ["Stop dispensing", ["dosage_stop"]], ["Hold to dispense", ["doseur_maintenu"]],
      ["Flow + / −", ["debit_plus", "debit_moins"]], ["Suck-back", ["doseur_retrait"]]];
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
      if (suiviActif) rob.append(noeud("circle", { cx, cy, r: 16, class: "poignee" }));          // poignée : le point rouge est saisissable
      rob.append(noeud("circle", { cx, cy, r: 7 }), noeud("path", { d: `M${cx - 16} ${cy}h32M${cx} ${cy - 16}v32` }));
      if (cibleSuivi) {                                                                           // où le doigt tient le point
        const [tx, ty] = pointSvg(cibleSuivi);
        svg.append(noeud("line", { x1: cx, y1: cy, x2: tx, y2: ty, class: "cible-ligne" }), noeud("circle", { cx: tx, cy: ty, r: 9, class: "cible" }));
      }
    }
    const taille = calibration ? `${decimale(calibration.largeur_mm)} × ${decimale(calibration.profondeur_mm)}` : `${decimale(vue.w)} × ${decimale(vue.h)}`;
    puceTaille.textContent = (calibration ? "Table " : "Travel ") + taille + " mm";
    puceSource.textContent = point ? "Position read from the robot" : "Position unavailable";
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
    btnSuivi.disabled = !ok;
    if (!ok && (suiviActif || glisse !== null)) { suiviActif = false; relacherSuivi(); majSuiviUI(); }   // plus autorisé : suivi coupé
    moins.disabled = plus.disabled = pilote.dosageEnCours();
    btnStart.disabled = !doseurOk || verrouille; btnMaintenir.disabled = !doseurOk || verrouille;
    btnRetrait.disabled = !doseurOk || verrouille; btnStop.disabled = !(liaison && liaison.ouverte());
    infoSec.style.display = "";
    if (!e || !e.robot.connecte) { infoSec.className = "alerte warn"; infoSec.textContent = "Robot not connected: see Bench › Start-up."; }
    else if (!e.robot.arme) { infoSec.className = "alerte warn"; infoSec.textContent = "Robot not armed: see Bench › Start-up."; }
    else if (!zoneLibre.checked) { infoSec.className = "alerte warn"; infoSec.textContent = "Tick the box to allow movements."; }
    else if (e.robot.simule) { infoSec.className = "alerte warn"; infoSec.textContent = "Simulated robot: no real movement."; }
    else { infoSec.className = "alerte ok"; infoSec.textContent = "Movements allowed."; }
    const texteDefaut = defautDoseur || (e && e.doseur.defaut ? "Dispenser fault" : null);
    // Visible seulement s'il y a quelque chose à dire : défaut (rouge) ou doseur non connecté ; rien quand tout va bien.
    const connecte = !!(e && e.doseur.connecte);
    alerteDoseur.style.display = !texteDefaut && connecte ? "none" : "";
    alerteDoseur.className = "alerte " + (texteDefaut ? "err" : "warn");
    alerteTexte.textContent = texteDefaut || "Dispenser not connected";
    btnAcquitter.style.display = texteDefaut ? "" : "none";
  }
  const erreur = (t) => { msgErreur.textContent = t || ""; msgErreur.style.display = t ? "" : "none"; };

  // ---------------------------------------------------------------- liaison
  function connecter() {
    const url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/manuel";
    liaison = creerLiaison({
      url,
      onOuverte: () => { liaisonEtat.style.display = "none"; majEtatCommandes(); },
      onFermee: () => { pilote.toutArreter(); relacherSuivi(); if (!demonte) { liaisonEtat.style.display = ""; majEtatCommandes(); } },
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

  // ---------------------------------------------------------------- suivi du stylet : attraper le point rouge et le déplacer
  // Le serveur déplace le robot par petits pas (M2) vers la cible tenue, à Z constant et vitesse plafonnée ; relâcher = arrêt.
  const pointEcran = ([sx, sy]) => {
    const m = svg.getScreenCTM(); if (!m) return null;
    const p = svg.createSVGPoint(); p.x = sx; p.y = sy; const r = p.matrixTransform(m); return [r.x, r.y];
  };
  const pointDepuisEcran = (cx, cy) => {
    const m = svg.getScreenCTM(); if (!m) return null;
    const p = svg.createSVGPoint(); p.x = cx; p.y = cy; const r = p.matrixTransform(m.inverse()); return [r.x, r.y];
  };
  const envoyerSuivi = (msg) => { if (msg && liaison) liaison.envoyer(msg); };
  function majSuiviUI() {
    btnSuivi.textContent = "Stylus follow: " + (suiviActif ? "on" : "off");
    btnSuivi.classList.toggle("on", suiviActif); btnSuivi.setAttribute("aria-pressed", String(suiviActif));
    plateau.classList.toggle("suivi", suiviActif);
    dessinerPlateau(calibrationCourante);
  }
  function relacherSuivi() {
    if (rappelSuivi !== null) { clearInterval(rappelSuivi); rappelSuivi = null; }
    const etait = glisse !== null;
    glisse = null; cibleSuivi = null; limiteur.vider();
    plateau.classList.remove("saisi");
    if (etait) { if (liaison) liaison.envoyer({ type: "suivi_stop" }); dessinerPlateau(calibrationCourante); }
  }
  function deplacerSuivi(e) {
    const p = pointDepuisEcran(e.clientX, e.clientY); if (!p) return;
    cibleSuivi = cibleBornee(cibleRobot(p[0], p[1]), limites);
    envoyerSuivi(limiteur.deposer(cibleSuivi, performance.now()));
    dessinerPlateau(calibrationCourante);
  }
  btnSuivi.addEventListener("click", () => {
    if (!autorise()) return;
    suiviActif = !suiviActif;
    if (!suiviActif) relacherSuivi();
    majSuiviUI();
  });
  plateau.addEventListener("pointerdown", (e) => {
    if (!suiviActif || glisse !== null || !autorise() || !position || !Number.isFinite(position.x_mm)) return;
    if (!peutAttraper([e.clientX, e.clientY], pointEcran(pointSvg(position)), RAYON_SAISIE_PX)) return;   // il faut attraper le point rouge
    e.preventDefault(); plateau.setPointerCapture(e.pointerId);
    glisse = e.pointerId; plateau.classList.add("saisi"); erreur("");
    deplacerSuivi(e);
    rappelSuivi = setInterval(() => envoyerSuivi(limiteur.rappeler(performance.now())), PERIODE_RAPPEL_MS);
  });
  plateau.addEventListener("pointermove", (e) => { if (e.pointerId === glisse) deplacerSuivi(e); });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) plateau.addEventListener(ev, (e) => { if (e.pointerId === glisse) relacherSuivi(); });
  plateau.addEventListener("contextmenu", (e) => { if (suiviActif) e.preventDefault(); });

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
    if (editeur) { editeur(); editeur = null; btnEditer.textContent = "Edit keys"; return; }
    btnEditer.textContent = "Close editor";
    editeur = monterEditeur(zoneEditeur, {
      getTouches: () => touches, setTouches: (t) => { touches = t; afficherTouches(); }, appeler,
      pause: (p) => { if (p) pilote.activer(false); else majEtatCommandes(); },
    });
  });

  // ---------------------------------------------------------------- clavier et sécurités du navigateur
  const surKeydown = (e) => {
    if (e.code === "Escape") { pilote.toutArreter(); relacherSuivi(); return; }
    if (e.repeat || saisieTexte(e)) return;
    const l = touches.find((t) => t.touche === e.code);
    if (!l) return;
    e.preventDefault();
    pilote.presser(e.code, l, e.shiftKey);
  };
  const surKeyup = (e) => pilote.relacher(e.code);
  const toutArreter = () => { pilote.toutArreter(); relacherSuivi(); };
  const surVisibilite = () => { if (document.hidden) toutArreter(); };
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
    relacherSuivi();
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
