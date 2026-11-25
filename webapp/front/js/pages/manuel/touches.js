// Touches du Manuel : libellés (logique pure) et éditeur « Modifier les touches ».
import { el } from "../../dom.js";

export const ACTIONS = {
  robot_continu: "Robot : déplacement continu",
  robot_pas: "Robot : un pas",
  doseur_maintenu: "Doseur tant que la touche est tenue",
  dosage_start: "Start dosage",
  dosage_stop: "Stop dosage",
  doseur_retrait: "Retrait",
  debit_plus: "Débit +",
  debit_moins: "Débit −",
  niveau_suivant: "Vitesse suivante",
  pas_suivant: "Mode pas à pas / continu",
};

const NOMS = { Space: "Espace", ArrowUp: "Haut", ArrowDown: "Bas", ArrowLeft: "Gauche", ArrowRight: "Droite",
  Equal: "+", Minus: "−", PageUp: "Page haut", PageDown: "Page bas", BracketLeft: "[", BracketRight: "]" };

export function nomTouche(code) {
  if (NOMS[code]) return NOMS[code];
  const m = /^(?:Key|Digit)(.)$/.exec(code);
  return m ? m[1] : code;
}

export function libelleLiaison({ action, params = {} }) {
  const sens = params.sens > 0 ? "+" : "−";
  if (action === "robot_continu") return `Robot ${params.axe}${sens} (continu)`;
  if (action === "robot_pas") return `Robot ${params.axe}${sens} (un pas)`;
  if (action === "doseur_maintenu") return "Doseur (maintenu)";
  return ACTIONS[action] || action;
}

export function validerBrouillon(touches) {
  const vues = new Set();
  for (const t of touches) {
    if (t.touche === "Escape") return "La touche Échap est réservée à l'arrêt d'urgence.";
    if (vues.has(t.touche)) return `La touche ${nomTouche(t.touche)} est déjà utilisée par une autre action.`;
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
      const b = el("button", "btn sm", capture === i ? "Appuyer sur une touche…" : nomTouche(l.touche)); b.type = "button";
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
      montrer("La touche Échap est réservée à l'arrêt d'urgence.");
    } else { e.preventDefault(); e.stopImmediatePropagation(); brouillon[capture].touche = e.code; montrer(""); }
    capture = null; pause(false); dessiner();
  };
  window.addEventListener("keydown", surTouche, true);

  const bouton = (texte, fn, classe = "btn sm") => { const b = el("button", classe, texte); b.type = "button"; b.addEventListener("click", fn); return b; };
  const actions = el("div", "editeur-actions");
  actions.append(
    bouton("Ajouter une touche", () => { brouillon.push({ touche: "KeyA", action: "doseur_retrait", params: {} }); dessiner(); }),
    bouton("Touches par défaut", async () => {
      try { brouillon = (await appeler("/api/touches/defaut")).touches; dessiner(); montrer("Défauts chargés : Enregistrer pour les appliquer.", true); }
      catch (e) { montrer(e.message); }
    }),
    bouton("Enregistrer", async () => {
      const erreur = validerBrouillon(brouillon);
      if (erreur) { montrer(erreur); return; }
      try {
        await appeler("/api/config", { methode: "PUT", corps: { touches: brouillon } });
        setTouches(JSON.parse(JSON.stringify(brouillon))); montrer("Touches enregistrées.", true);
      } catch (e) { montrer(e.message); }
    }, "btn sm pri"),
    bouton("Annuler", () => { brouillon = JSON.parse(JSON.stringify(getTouches())); dessiner(); montrer(""); }),
  );
  boite.append(table, actions, msg);
  conteneur.replaceChildren(boite);
  dessiner();
  return () => { window.removeEventListener("keydown", surTouche, true); pause(false); conteneur.replaceChildren(); };
}
