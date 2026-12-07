// Pavé de déplacement réutilisable (flèches X/Y/Z + vitesse + position en direct), sans doseur ni touches clavier.
// Utilisé là où l'on doit amener le robot à la main sans quitter la page (calibration, plus tard apprentissage de l'Atelier).
// La page Manuel garde son propre pavé (mêlé au doseur et au suivi du stylet) ; la logique de sécurité commune est dans
// pilote.js (un axe à la fois, arrêt général) et liaison.js (WebSocket /ws/manuel avec chien de garde côté serveur).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { creerPilote } from "./pilote.js";
import { creerLiaison } from "./liaison.js";

const NIVEAUX = [["Slow", 5], ["Medium", 7], ["Fast", 47]];
// Vitesses proposées : [libellé, mm/s, niveau JOG]. Pavé « Z seul » (assistant de hauteur) : lent et rapide seulement.
export const niveauxPave = (axes = "xyz") => NIVEAUX.map(([nom, v], i) => [nom, v, i]).filter(([, , i]) => axes !== "z" || i !== 1);
// Pavé « Z seul » : pas à pas uniquement (un clic = un petit déplacement, rien ne continue ensuite). Le JOG ne s'arrête
// que ~300 ms après le relâchement : trop tard près du plateau (le robot a cogné le 2026-12-06). Pas en mm, 5 mm au plus.
export const PAS_Z_MM = [0.1, 0.5, 1, 5];
export const PAS_Z_DEFAUT_MM = 1;
const robot = (axe, sens) => ({ action: "robot_continu", params: { axe, sens } });
// Modes de déplacement : maintien (JOG continu) ou un pas par appui. Par défaut un pas de 1 mm : près du plateau le JOG continu
// dépasse (le robot s'arrête 260-360 ms après le relâchement, ~15 mm en rapide) et le serveur le refuse à moins de 20 mm.
export const MODES_PAVE = [["Hold", null], ["10 mm", 10], ["1 mm", 1], ["0.1 mm", 0.1]];
export const MODE_PAVE_DEFAUT = 2;

// Autorisation de bouger : pure. `etat` = état du store (etat.robot.connecte / arme / simule), ou null.
export function autorisationPave({ zoneLibre, etat, liaisonOuverte }) {
  const r = etat && etat.robot;
  if (!r || !r.connecte) return { ok: false, niveau: "warn", texte: "Robot not connected: see Bench › Start-up." };
  if (!r.arme) return { ok: false, niveau: "warn", texte: "Robot not armed: see Bench › Start-up." };
  if (!zoneLibre) return { ok: false, niveau: "warn", texte: "Tick the box to allow movements." };
  if (!liaisonOuverte) return { ok: false, niveau: "warn", texte: "Link closed: reconnect to move the robot." };
  if (r.simule) return { ok: true, niveau: "warn", texte: "Simulated robot: no real movement." };
  return { ok: true, niveau: "ok", texte: "Movements allowed." };
}

// Monte le pavé dans `conteneur`. Renvoie { position(), demonter() }.
// axes = "z" : pavé réduit de l'assistant de hauteur (le robot reste au-dessus du point) : ▲ Up / ▼ Down pleine largeur,
// vitesses Slow / Fast, pas de flèches X/Y.
export function monterPave(conteneur, { store, axes = "xyz", onPosition = () => {} }) {
  let niveau = 0, liaison = null, position = null, demonte = false;      // vitesse lente par défaut
  const zSeul = axes === "z";
  // Pavé « Z seul » (assistant de hauteur) : pas à pas uniquement, pas de PAS_Z_MM (validé au robot réel le 2026-12-06).
  // Pavé complet : maintien (JOG) ou pas de 10 / 1 / 0,1 mm, un pas de 1 mm par défaut.
  let mode = MODE_PAVE_DEFAUT, pasMm = PAS_Z_DEFAUT_MM;
  const modePas = () => zSeul || MODES_PAVE[mode][1] !== null;

  const pilote = creerPilote({
    envoyer: (m) => liaison && liaison.envoyer(m),
    getNiveau: () => niveau, getPasMm: () => (zSeul ? pasMm : MODES_PAVE[mode][1] || 1), getModePas: modePas, getDebit: () => 0,
    onChange: () => majEtat(),
  });

  const racine = el("div", "pave-deplacement");
  const cote = el("label", "securite"), zoneLibre = el("input");
  zoneLibre.type = "checkbox";
  cote.append(zoneLibre, el("span", "", "Area clear, hand on the emergency stop"));
  const info = el("div", "alerte warn");
  const btnReconnecter = el("button", "btn sm", "Reconnect"); btnReconnecter.type = "button"; btnReconnecter.style.display = "none";

  const touches = [];
  function touche(grand, petit, action) {
    const b = el("button", "touche"); b.type = "button";
    b.append(grand); if (petit) b.append(el("small", "", petit));
    const id = "pave:" + (petit || grand);
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); pilote.presser(id, action); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, () => pilote.relacher(id));
    b.addEventListener("contextmenu", (e) => e.preventDefault());
    touches.push(b);
    return b;
  }
  const pave = el("div", "pad");
  if (!zSeul) pave.append(el("div"), touche("↑", "X−", robot("X", -1)), el("div"),
    touche("←", "Y−", robot("Y", -1)), touche("↓", "X+", robot("X", 1)), touche("→", "Y+", robot("Y", 1)));
  const paveZ = el("div", zSeul ? "pad-z pad-z-seul" : "pad-z");
  if (zSeul) paveZ.append(touche("▲ Up", "", robot("Z", -1)), touche("▼ Down", "", robot("Z", 1)));   // Z+ fait descendre
  else paveZ.append(touche("Z + (down)", "", robot("Z", 1)), touche("Z − (up)", "", robot("Z", -1)));
  const segVitesse = el("div", "seg");
  const afficherVitesse = () => segVitesse.replaceChildren(...(zSeul ? PAS_Z_MM.map((p) => {
    const b = el("button", p === pasMm ? "on" : "", `${p} mm`); b.type = "button"; b.title = `Each click moves ${p} mm`;
    b.setAttribute("aria-pressed", String(p === pasMm));
    b.addEventListener("click", () => { pasMm = p; afficherVitesse(); });
    return b;
  }) : niveauxPave(axes).map(([nom, v, i]) => {
    const b = el("button", i === niveau ? "on" : "", nom); b.type = "button"; b.title = `${v} mm/s`;
    b.setAttribute("aria-pressed", String(i === niveau));
    b.addEventListener("click", () => { niveau = i; afficherVitesse(); });
    return b;
  })));
  const segMode = el("div", "seg");
  segMode.title = "Hold = moves while pressed. Steps = one press, one step (use 1 mm, then 0.1 mm, near the table).";
  const afficherMode = () => {
    segMode.hidden = zSeul;                                            // Z seul : toujours pas à pas
    segMode.replaceChildren(...MODES_PAVE.map(([nom], i) => {
      const b = el("button", i === mode ? "on" : "", nom); b.type = "button";
      b.setAttribute("aria-pressed", String(i === mode));
      b.addEventListener("click", () => { pilote.toutArreter(); mode = i; afficherMode(); });
      return b;
    }));
    segVitesse.hidden = !zSeul && modePas();                           // vitesse : seulement au maintien ; Z seul : choix du pas
  };
  const posLigne = el("div", "pos-ligne mono");
  if (zSeul) racine.classList.add("pave-z-seul");
  racine.append(cote, info, btnReconnecter, ...(zSeul ? [] : [pave]), paveZ, segMode, segVitesse, posLigne);
  conteneur.append(racine);

  function majPosition(p) {
    position = p && Number.isFinite(p.x_mm) ? p : null;
    posLigne.textContent = position
      ? `X ${decimale(position.x_mm)}  Y ${decimale(position.y_mm)}  Z ${decimale(position.z_mm)}`
      : "Position unavailable";
  }
  function majEtat() {
    const a = autorisationPave({ zoneLibre: zoneLibre.checked, etat: store.courant(), liaisonOuverte: !!(liaison && liaison.ouverte()) });
    pilote.activer(a.ok);
    for (const b of touches) b.disabled = !a.ok;
    info.className = "alerte " + a.niveau; info.textContent = a.texte;
    btnReconnecter.style.display = !demonte && !(liaison && liaison.ouverte()) ? "" : "none";
  }

  function connecter() {
    const url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/manuel";
    liaison = creerLiaison({
      url,
      onOuverte: majEtat,
      onFermee: () => { pilote.toutArreter(); if (!demonte) majEtat(); },
      onErreur: (t) => { info.className = "alerte err"; info.textContent = t; },
      onEtat: (m) => { majPosition(m.position); pilote.synchroniser(m.doseur !== null && m.doseur !== undefined); onPosition(position); },
    });
  }
  btnReconnecter.addEventListener("click", connecter);
  zoneLibre.addEventListener("change", majEtat);
  const desabonner = store.abonner(majEtat);
  const battement = setInterval(() => { if (pilote.battementNecessaire() && liaison) liaison.envoyer({ type: "battement" }); }, 50);
  const toutArreter = () => pilote.toutArreter();
  const surVisibilite = () => { if (document.hidden) toutArreter(); };
  window.addEventListener("blur", toutArreter); window.addEventListener("pagehide", toutArreter);
  document.addEventListener("visibilitychange", surVisibilite);

  afficherVitesse(); afficherMode(); majPosition(null); majEtat(); connecter();

  return {
    // Dernière position reçue, mais null si la liaison est fermée (elle serait périmée : l'appelant relit alors le robot).
    position: () => (liaison && liaison.ouverte() ? position : null),
    zoneLibre: () => zoneLibre.checked,
    caseZone: cote,                    // la case « Area clear » (l'appelant peut la placer ailleurs : elle garde son effet)
    demonter() {
      demonte = true;
      pilote.toutArreter();
      if (liaison) liaison.fermer();
      clearInterval(battement); desabonner();
      window.removeEventListener("blur", toutArreter); window.removeEventListener("pagehide", toutArreter);
      document.removeEventListener("visibilitychange", surVisibilite);
      racine.remove();
    },
  };
}
