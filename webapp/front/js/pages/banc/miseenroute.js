// Banc › Mise en route : check-list de 7 étapes lue sur le serveur (GET /robot/preparation).
import { el } from "../../dom.js";

const BADGES = {
  ok: { texte: "OK", classe: "b-ok" },
  attente: { texte: "To do", classe: "b-warn" },
  en_cours: { texte: "In progress", classe: "b-warn" },
  ko: { texte: "To fix", classe: "b-err" },
};
// Actions qui font bouger le robot : bloquées tant que la case de sécurité n'est pas cochée.
const ACTIONS_MOUVEMENT = new Set(["initialiser", "armer", "annuler"]);

// Port doseur proposé au départ : le premier port réel ; la simulation seulement s'il n'y en a aucun (un doseur
// simulé ne dépose rien : il ne doit jamais être choisi sans que l'opérateur le veuille).
export function portInitial(ports) {
  return ports.length ? ports[0].port : "";
}

// Port à afficher pour un doseur déjà connecté ("" = simulation), ou null s'il n'est pas connecté.
export function portReel(doseur) {
  if (!doseur || !doseur.connecte) return null;
  return doseur.simule || !doseur.port ? "" : doseur.port;
}

// Logique pure : ce qu'on affiche pour une étape renvoyée par le serveur.
export function vueEtape(etape) {
  return {
    titre: etape.titre,
    detail: etape.detail,
    commande: etape.commande || null,
    badge: BADGES[etape.etat] || BADGES.attente,
    action: etape.action
      ? { libelle: etape.libelle || "Run", appel: etape.action, exigeConfirmation: ACTIONS_MOUVEMENT.has(etape.action) }
      : null,
  };
}

// Copie dans le presse-papiers. L'iPad ouvre la page en http : pas de navigator.clipboard, d'où le repli.
async function copier(texte) {
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(texte); return true; } catch (e) { /* refusé : repli */ }
  }
  const zone = el("textarea"); zone.value = texte;
  zone.style.cssText = "position:fixed;opacity:0";
  document.body.append(zone); zone.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { /* copie impossible */ }
  zone.remove();
  return ok;
}

function blocCommande(commande) {
  const bloc = el("div", "commande");
  const b = el("button", "btn sm", "Copy"); b.type = "button";
  b.addEventListener("click", async () => {
    b.textContent = (await copier(commande)) ? "Copied" : "Select and copy";
    setTimeout(() => { b.textContent = "Copy"; }, 2000);
  });
  bloc.append(el("code", "", commande), b);
  return bloc;
}

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Start-up"));
  const options = el("div", "options");
  const champIp = el("input", "val"); champIp.placeholder = "Robot IP"; champIp.setAttribute("aria-label", "Robot IP address");
  const caseSim = el("input"); caseSim.type = "checkbox";
  const caseSecu = el("input"); caseSecu.type = "checkbox";
  const lblSim = el("label"); lblSim.append(caseSim, "Simulation (no hardware)");
  const lblSecu = el("label"); lblSecu.append(caseSecu, "Operator present, area clear, hand on the emergency stop");
  options.append(champIp, lblSim, lblSecu);
  const bandeau = el("div", "alerte");
  const liste = el("div", "");
  const message = el("div", "alerte err"); message.style.display = "none";
  carte.append(options, bandeau, liste, message);
  conteneur.replaceChildren(carte);

  let occupe = false, enVol = false, signature = "", portDoseur = "", portChoisi = false;

  const parametres = () => {
    const q = new URLSearchParams();
    if (champIp.value.trim()) q.set("ip", champIp.value.trim());
    if (caseSim.checked) q.set("sim", "true");
    return q.toString();
  };
  const post = (url, corps) => appeler(url, { methode: "POST", corps });
  const ACTIONS = {
    reseau: async () => {}, recontrole: async () => {},
    ping: () => post("/robot/ping?" + parametres()),
    connecter: () => post("/robot/connecter", caseSim.checked ? { sim: true } : { ip: champIp.value.trim() || null }),
    initialiser: () => post("/robot/initialiser"), annuler: () => post("/robot/annuler"),
    armer: () => post("/robot/armer"), desarmer: () => post("/robot/desarmer"),
    doseur: () => post("/doseur/connecter", portDoseur === "" ? { sim: true } : { port: portDoseur }),
  };

  function montrer(texte) { message.textContent = texte || ""; message.style.display = texte ? "" : "none"; }

  async function lancer(appel, bouton) {
    montrer("");
    occupe = true; bouton.disabled = true;
    try { await ACTIONS[appel](); } catch (e) { montrer(e.message + (e.aide ? " — " + e.aide : "")); }
    occupe = false;
    await rafraichir();
  }

  async function remplirPorts(select) {
    try {
      const { ports } = await appeler("/doseur/ports");
      select.replaceChildren(new Option("Simulation (no dispenser)", ""));
      for (const p of ports) select.append(new Option(p.port + (p.description ? " — " + p.description : ""), p.port));
      if (!portChoisi) {
        // Doseur déjà connecté : on affiche le port RÉELLEMENT utilisé (pas le premier de la liste).
        let reel = null;
        try { reel = portReel((await appeler("/api/etat")).doseur); } catch (e) { /* état illisible : port proposé par défaut */ }
        portDoseur = reel !== null ? reel : portInitial(ports); portChoisi = true;
      }
      select.value = portDoseur;
    } catch (e) { /* liste indisponible : reste sur la simulation */ }
  }

  function ligne(etape, index) {
    const v = vueEtape(etape);
    const d = el("div", "step " + (etape.etat === "ok" ? "ok" : ""));
    const texte = el("div", "", v.titre); texte.append(el("small", "", v.detail));
    if (v.commande) texte.append(blocCommande(v.commande));
    const badge = el("span", "badge " + v.badge.classe, v.badge.texte);
    d.append(el("span", "n", String(index + 1)), texte, badge);
    if (v.action) {
      const actions = el("div", "actions");
      if (v.action.appel === "doseur") {
        const sel = el("select", "val"); sel.style.width = "220px";
        sel.addEventListener("change", () => { portDoseur = sel.value; portChoisi = true; });
        remplirPorts(sel);
        actions.append(sel);
      }
      const b = el("button", "btn sm" + (etape.etat !== "ok" ? " pri" : ""), v.action.libelle);
      b.type = "button"; b.dataset.mouvement = v.action.exigeConfirmation ? "1" : "";
      b.disabled = v.action.exigeConfirmation && !caseSecu.checked;
      b.addEventListener("click", () => lancer(v.action.appel, b));
      actions.append(b);
      d.append(actions);
    }
    return d;
  }

  function afficher(prep) {
    const sig = JSON.stringify(prep.etapes) + "|" + caseSecu.checked;
    if (sig !== signature) {
      signature = sig;
      liste.replaceChildren(...prep.etapes.map(ligne));
    }
    if (!champIp.value) champIp.value = prep.ip;
    const ok = prep.etapes.filter((e) => e.etat === "ok").length;
    bandeau.className = "alerte " + (prep.pret ? "ok" : "warn");
    bandeau.textContent = prep.pret ? "Everything is ready." : `${ok} / ${prep.etapes.length} steps validated.`;
  }

  async function rafraichir() {
    if (enVol) return;                         // pas de chevauchement si le serveur est lent
    enVol = true;
    try { afficher(await appeler("/robot/preparation?" + parametres(), { delaiMs: 8000 })); } catch (e) { montrer(e.message); }
    enVol = false;
  }

  caseSim.addEventListener("change", () => { signature = ""; rafraichir(); });
  caseSecu.addEventListener("change", () => { signature = ""; rafraichir(); });
  champIp.addEventListener("change", rafraichir);
  rafraichir();
  const minuteur = setInterval(() => { if (!occupe) rafraichir(); }, 2500);
  return () => clearInterval(minuteur);
}
