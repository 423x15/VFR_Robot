// Pavé de déplacement réutilisable (flèches X/Y/Z + vitesse + position en direct), sans doseur ni touches clavier.
// Utilisé là où l'on doit amener le robot à la main sans quitter la page (calibration, plus tard apprentissage de l'Atelier).
// La page Manuel garde son propre pavé (mêlé au doseur et au suivi du stylet) ; la logique de sécurité commune est dans
// pilote.js (un axe à la fois, arrêt général) et liaison.js (WebSocket /ws/manuel avec chien de garde côté serveur).
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { creerPilote } from "./pilote.js";
import { creerLiaison } from "./liaison.js";

const NIVEAUX = [["Slow", 5], ["Medium", 7], ["Fast", 47]];
const robot = (axe, sens) => ({ action: "robot_continu", params: { axe, sens } });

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
export function monterPave(conteneur, { store }) {
  let niveau = 0, liaison = null, position = null, demonte = false;      // vitesse lente par défaut

  const pilote = creerPilote({
    envoyer: (m) => liaison && liaison.envoyer(m),
    getNiveau: () => niveau, getPasMm: () => 1, getModePas: () => false, getDebit: () => 0,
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
  pave.append(el("div"), touche("↑", "X−", robot("X", -1)), el("div"),
    touche("←", "Y−", robot("Y", -1)), touche("↓", "X+", robot("X", 1)), touche("→", "Y+", robot("Y", 1)));
  const paveZ = el("div", "pad-z");
  paveZ.append(touche("Z + (down)", "", robot("Z", 1)), touche("Z − (up)", "", robot("Z", -1)));
  const segVitesse = el("div", "seg");
  const afficherVitesse = () => segVitesse.replaceChildren(...NIVEAUX.map(([nom, v], i) => {
    const b = el("button", i === niveau ? "on" : "", `${nom} · ${v} mm/s`); b.type = "button";
    b.addEventListener("click", () => { niveau = i; afficherVitesse(); });
    return b;
  }));
  const posLigne = el("div", "pos-ligne mono");
  racine.append(cote, info, btnReconnecter, pave, paveZ, segVitesse, posLigne);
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
      onEtat: (m) => { majPosition(m.position); pilote.synchroniser(m.doseur !== null && m.doseur !== undefined); },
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

  afficherVitesse(); majPosition(null); majEtat(); connecter();

  return {
    // Dernière position reçue, mais null si la liaison est fermée (elle serait périmée : l'appelant relit alors le robot).
    position: () => (liaison && liaison.ouverte() ? position : null),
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
