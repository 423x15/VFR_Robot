// Touches du Manuel : libellés (logique pure) et éditeur « Modifier les touches ».
import { el } from "../../dom.js";

export const ACTIONS = {
  robot_continu: "Robot: continuous move",
  robot_pas: "Robot: one step",
  doseur_maintenu: "Dispense while the key is held",
  dosage_start: "Start dispensing",
  dosage_stop: "Stop dispensing",
  doseur_retrait: "Suck-back",
  debit_plus: "Flow +",
  debit_moins: "Flow −",
  niveau_suivant: "Next speed",
  pas_suivant: "Step by step / continuous mode",
};

const NOMS = { Space: "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  Equal: "+", Minus: "−", PageUp: "Page up", PageDown: "Page down", BracketLeft: "[", BracketRight: "]" };

export function nomTouche(code) {
  if (NOMS[code]) return NOMS[code];
  const m = /^(?:Key|Digit)(.)$/.exec(code);
  return m ? m[1] : code;
}

export function libelleLiaison({ action, params = {} }) {
  const sens = params.sens > 0 ? "+" : "−";
  if (action === "robot_continu") return `Robot ${params.axe}${sens} (continuous)`;
  if (action === "robot_pas") return `Robot ${params.axe}${sens} (one step)`;
  if (action === "doseur_maintenu") return "Dispenser (held)";
  return ACTIONS[action] || action;
}

export function validerBrouillon(touches) {
  const vues = new Set();
  for (const t of touches) {
    if (t.touche === "Escape") return "The Esc key is reserved for the emergency stop.";
    if (vues.has(t.touche)) return `The ${nomTouche(t.touche)} key is already used by another action.`;
    vues.add(t.touche);
  }
  return null;
}

function parametresPar(action) {
  if (action.startsWith("robot_")) return { axe: "X", sens: 1 };
  if (action === "doseur_maintenu") return { tension_v: 3 };
  return {};
}

function liste(valeurs, courant, onChange) {
  const s = el("select", "val");
  for (const [v, t] of valeurs) {
    const o = el("option", "", t); o.value = v; o.selected = String(v) === String(courant); s.append(o);
  }
  s.addEventListener("change", () => onChange(s.value));
  return s;
}

// Éditeur : brouillon local ; rien n'est appliqué avant « Enregistrer ». `pause(bool)` désactive le pilotage
// pendant la capture d'une touche. Renvoie la fonction de démontage.
export function monterEditeur(conteneur, { getTouches, setTouches, appeler, pause }) {
  let brouillon = JSON.parse(JSON.stringify(getTouches()));
  let capture = null;
  const boite = el("div", "editeur-touches");
  const table = el("div", "editeur-lignes");
  const msg = el("div", "alerte"); msg.style.display = "none";
  const montrer = (t, ok = false) => { msg.textContent = t || ""; msg.className = "alerte " + (ok ? "ok" : "err"); msg.style.display = t ? "" : "none"; };

  function dessiner() {
    table.replaceChildren();
    brouillon.forEach((l, i) => {
      const ligne = el("div", "editeur-ligne");
      const b = el("button", "btn sm", capture === i ? "Press a key…" : nomTouche(l.touche)); b.type = "button";
      b.addEventListener("click", () => { capture = i; pause(true); dessiner(); });
      const a = liste(Object.entries(ACTIONS), l.action, (v) => { l.action = v; l.params = parametresPar(v); dessiner(); });
      ligne.append(b, a);
      if (l.action.startsWith("robot_")) {
        ligne.append(liste([["X", "X"], ["Y", "Y"], ["Z", "Z"]], l.params.axe, (v) => { l.params.axe = v; }),
          liste([[1, "+"], [-1, "−"]], l.params.sens, (v) => { l.params.sens = parseInt(v, 10); }));
      }
      const x = el("button", "btn sm", "Retirer"); x.type = "button";
      x.addEventListener("click", () => { brouillon.splice(i, 1); dessiner(); });
      ligne.append(x);
      table.append(ligne);
    });
  }

  const surTouche = (e) => {
    if (capture === null) return;
    if (e.code === "Escape") {                       // Échap n'est jamais avalée : elle déclenche toujours l'ARRÊT
      montrer("The Esc key is reserved for the emergency stop.");
    } else { e.preventDefault(); e.stopImmediatePropagation(); brouillon[capture].touche = e.code; montrer(""); }
    capture = null; pause(false); dessiner();
  };
  window.addEventListener("keydown", surTouche, true);

  const bouton = (texte, fn, classe = "btn sm") => { const b = el("button", classe, texte); b.type = "button"; b.addEventListener("click", fn); return b; };
  const actions = el("div", "editeur-actions");
  actions.append(
    bouton("Add a key", () => { brouillon.push({ touche: "KeyA", action: "doseur_retrait", params: {} }); dessiner(); }),
    bouton("Default keys", async () => {
      try { brouillon = (await appeler("/api/touches/defaut")).touches; dessiner(); montrer("Defaults loaded: Save to apply them.", true); }
      catch (e) { montrer(e.message); }
    }),
    bouton("Save", async () => {
      const erreur = validerBrouillon(brouillon);
      if (erreur) { montrer(erreur); return; }
      try {
        await appeler("/api/config", { methode: "PUT", corps: { touches: brouillon } });
        setTouches(JSON.parse(JSON.stringify(brouillon))); montrer("Keys saved.", true);
      } catch (e) { montrer(e.message); }
    }, "btn sm pri"),
    bouton("Cancel", () => { brouillon = JSON.parse(JSON.stringify(getTouches())); dessiner(); montrer(""); }),
  );
  boite.append(table, actions, msg);
  conteneur.replaceChildren(boite);
  dessiner();
  return () => { window.removeEventListener("keydown", surTouche, true); pause(false); conteneur.replaceChildren(); };
}
