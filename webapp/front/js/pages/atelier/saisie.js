// Saisie de l'Atelier : machine à états du pointeur (modes Naviguer/Dessiner, outils, brouillon). Logique pure.
//
// Événement pointeur : {phase: "down"|"move"|"up"|"cancel", id, type: "pen"|"touch"|"mouse",
//   u, v (position sur le plateau, mm), du, dv (déplacement du pointeur depuis le dernier événement, converti en mm
//   à partir des pixels : indépendant de la vue), px, py (pixels écran, pour le pincement),
//   cible (identifiant d'élément touché, "id#i" pour la poignée i, ou null)}.
import { formeDepuisGeste, echantillonner, pointsHorsPlateau } from "./formes.js";
import { longueurChemin } from "./modele.js";
import { echantillonnerCourbe } from "./courbe.js";

export const OUTILS = ["selection", "point", "libre", "courbe", "pinceau", "hauteur", "ligne", "rectangle", "cercle", "spirale", "sinusoide"];
const TOUCHES = { KeyV: "selection", KeyP: "point", KeyC: "libre", KeyL: "ligne", KeyR: "rectangle", KeyO: "cercle", KeyS: "spirale", KeyN: "sinusoide", KeyU: "courbe", KeyB: "pinceau", KeyH: "hauteur" };

// Outil lié à une touche (sans modificateur) ; Échap n'y figure jamais : elle est réservée à l'ARRÊT.
export function outilDepuisTouche(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  return TOUCHES[e.code] || null;
}

const SEUIL_PX = 5;      // en dessous, un appui qui tremble reste un appui (pas de translation ni de déplacement de vue)

const NOMS = { libre: "Freehand bead", courbe: "Curve", pinceau: "Flow brush", hauteur: "Height", ligne: "Line", rectangle: "Rectangle", cercle: "Circle", spirale: "Spiral", sinusoide: "Sine wave" };
const FORMES = ["ligne", "rectangle", "cercle", "spirale", "sinusoide"];

export function creerSaisie({ plateau, onVue = () => {}, onSelection = () => {}, onDeplacer = () => {}, onPoignee = () => {}, onBasculer = () => {}, onStation = () => {}, onHauteur = () => {}, onPeindre = () => {}, onAjouter = () => {}, onGeste = () => {} }) {
  const s = { plateau, demo: false, outil: "selection", mode: "naviguer", brouillon: null, message: "", selection: null };
  const actifs = new Map();
  let distancePincement = null;

  const dessinEnCours = () => [...actifs.values()].some((p) => p.role === "dessin");
  // Le brouillon disparaît (autre outil, Annuler, Valider) : les gestes de tracé en cours sont terminés, ils ne le touchent plus.
  const abandonnerDessins = () => { for (const p of actifs.values()) if (p.role === "dessin") p.role = "fini"; };
  const touchesActives = () => [...actifs.entries()].filter(([, p]) => p.type === "touch");
  const copie = (b) => (b ? { ...b, points: b.points.map((p) => [...p]) } : null);

  function distanceDoigts() {
    const t = touchesActives();
    return t.length === 2 ? Math.hypot(t[0][1].px - t[1][1].px, t[0][1].py - t[1][1].py) : null;
  }

  function debutDessin(p, e) {
    p.avant = copie(s.brouillon);
    s.message = "";
    const pt = [e.u, e.v];
    if (s.outil === "point") {
      const points = [...(s.brouillon ? s.brouillon.points : []), pt];
      s.brouillon = { outil: "point", points, nb: points.length };
    } else if (s.outil === "courbe") {
      const pointsCles = [...(s.brouillon ? s.brouillon.pointsCles : []), { u: e.u, v: e.v, rayon_mm: 0 }];
      s.brouillon = majCourbe({ outil: "courbe", pointsCles, ferme: s.brouillon ? s.brouillon.ferme : false });
    } else if (s.outil === "libre") {
      s.brouillon = { outil: "libre", points: [pt], nb: 1 };
    } else if (FORMES.includes(s.outil)) {
      s.brouillon = { outil: s.outil, points: [pt], nb: 1, p0: pt, forme: null };
    }
  }

  // Brouillon de courbe : `points` = chemin échantillonné (ou les points clés seuls tant qu'il y en a moins de 2).
  function majCourbe(b) {
    const chemin = echantillonnerCourbe(b.pointsCles, b.ferme);
    b.points = chemin.length ? chemin : b.pointsCles.map((k) => [k.u, k.v]);
    b.nb = b.pointsCles.length;
    return b;
  }

  function majForme(e) {
    const b = s.brouillon;
    b.forme = formeDepuisGeste(b.outil, b.p0, [e.u, e.v]);
    b.points = b.forme ? b.forme.chemin : [b.p0];
    b.nb = b.points.length;
  }

  function down(e) {
    const p = { type: e.type, px: e.px, py: e.py, x0: e.px, y0: e.py, u: e.u, v: e.v, depasse: false, role: "nav" };
    actifs.set(e.id, p);
    // Démo : un pointeur posé pendant un tracé (paume, second doigt) n'interfère pas ; le pincement n'existe pas.
    if (s.demo && dessinEnCours()) { p.role = "fini"; return; }
    if (!s.demo && e.type === "touch" && touchesActives().length === 2) {
      for (const [, t] of touchesActives()) t.role = "pinch";
      distancePincement = distanceDoigts();
      return;
    }
    const cible = e.cible || null;
    // Une poignée d'élément saisie hors brouillon prime sur l'outil de tracé (sinon on ajouterait un point par erreur).
    if (!s.demo && cible && cible.includes("#") && !s.brouillon) { p.role = "poignee"; p.cible = cible; p.mm = e.mm; onGeste("debut"); return; }
    if (s.outil === "hauteur" && !s.demo && e.type !== "touch") {                       // outil Height : le cordon visé reçoit un repère Z
      p.role = "hauteur";
      onHauteur({ phase: "down", id: cible && !cible.includes("#") ? cible : null, u: e.u, v: e.v, mm: e.mm });
      return;
    }
    if (s.outil === "pinceau" && !s.demo && e.type !== "touch") {                       // pinceau de débit : peint le cordon visé
      const visee = cible && !cible.includes("#") ? cible : null;
      if (visee && visee !== s.selection) { s.selection = visee; onSelection(visee); }
      p.role = "peinture"; p.cible = visee || s.selection; p.mm = e.mm;
      onPeindre({ phase: "down", id: p.cible, u: e.u, v: e.v, mm: e.mm });
      return;
    }
    if ((e.type !== "touch" || s.demo) && s.mode === "dessiner") { p.role = "dessin"; debutDessin(p, e); return; }
    if (e.type === "touch" && s.mode === "dessiner") return;          // le doigt ne dessine jamais : il navigue
    if (cible && cible.includes("#")) { p.role = "poignee"; p.cible = cible; p.mm = e.mm; onGeste("debut"); return; }
    if (cible) { p.role = "elem"; p.cible = cible; s.selection = cible; onSelection(cible); onGeste("debut"); }
  }

  function move(e) {
    const p = actifs.get(e.id);
    if (!p) return;
    p.px = e.px; p.py = e.py; p.u = e.u; p.v = e.v;
    if (!p.depasse && ["elem", "poignee", "nav"].includes(p.role)) {
      if (Math.hypot(e.px - p.x0, e.py - p.y0) < SEUIL_PX) return;
      p.depasse = true;
    }
    if (p.role === "pinch") {
      const d = distanceDoigts();
      if (d && distancePincement) {
        const t = touchesActives();
        if (!dessinEnCours()) onVue({ pincement: { facteur: d / distancePincement, centre: [(t[0][1].u + t[1][1].u) / 2, (t[0][1].v + t[1][1].v) / 2] } });
      }
      if (d) distancePincement = d;
    } else if (p.role === "dessin") {
      if (s.outil === "libre") {
        const b = s.brouillon;
        b.points.push([e.u, e.v]); b.nb = b.points.length;
      } else if (FORMES.includes(s.outil)) majForme(e);
    } else if (p.role === "peinture") {
      onPeindre({ phase: "move", id: p.cible, u: e.u, v: e.v, mm: e.mm || p.mm });
    } else if (p.role === "elem") {
      onDeplacer(p.cible, e.du, e.dv);
    } else if (p.role === "poignee") {
      const [id, cle] = p.cible.split("#");
      onPoignee(id, /^\d+$/.test(cle) ? Number(cle) : cle, e.u, e.v, e.mm || p.mm);
    } else if (p.role === "nav") {
      if (!dessinEnCours()) onVue({ deplacement: [e.du, e.dv] });
    }
  }

  function fin(e, annule) {
    const p = actifs.get(e.id);
    if (!p) return;
    actifs.delete(e.id);
    if (p.role === "elem" || p.role === "poignee") onGeste("fin");      // tout le glisser = une seule étape d'annulation
    if (p.role === "pinch") {
      distancePincement = null;
      for (const [, t] of touchesActives()) t.role = "nav";
    } else if (p.role === "dessin") {
      if (annule) s.brouillon = p.avant;
      else if (s.outil === "libre") { s.brouillon.points = echantillonner(s.brouillon.points, 1); s.brouillon.nb = s.brouillon.points.length; }
      else if (FORMES.includes(s.outil)) majForme(e);
      if (s.demo && !annule) validerAuto();
    } else if (p.role === "peinture") {
      onPeindre({ phase: "up", id: p.cible, u: e.u, v: e.v, mm: e.mm || p.mm });
    } else if (p.role === "poignee" && !annule && !p.depasse) {
      const [id, cle] = p.cible.split("#");
      if (s.outil === "hauteur") onStation(id, cle);              // outil Height : l'appui choisit le repère (rien n'est basculé)
      else if (/^\d+$/.test(cle)) onBasculer(id, Number(cle));    // sinon : bascule lisse / coin (courbes)
    } else if (p.role === "nav" && !annule && !p.depasse && s.mode === "naviguer") {
      s.selection = null; onSelection(null);
    }
  }

  // Démo : le tracé terminé est validé tout de suite ; un appui bref (moins de 1 mm de trait) donne un point.
  function validerAuto() {
    const b = s.brouillon;
    if (!b) return;
    if (b.outil === "libre" && (b.points.length < 2 || longueurChemin(b.points) < 1)) s.brouillon = { outil: "point", points: [b.points[0]], nb: 1 };
    const r = s.validerBrouillon();
    if (r.ok) onAjouter(r.elements);
    else { s.message = r.message; s.brouillon = null; abandonnerDessins(); }
  }

  s.pointeur = (e) => {
    if (e.phase === "down") down(e);
    else if (e.phase === "move") move(e);
    else if (e.phase === "up") fin(e, false);
    else if (e.phase === "cancel") fin(e, true);
  };

  s.choisirOutil = (outil) => {
    if (s.demo || !OUTILS.includes(outil)) return;
    s.message = s.brouillon ? "Path cancelled" : "";
    s.brouillon = null; abandonnerDessins();
    s.outil = outil;
    s.mode = outil === "selection" ? "naviguer" : "dessiner";
  };
  s.choisirMode = (mode) => {
    if (s.demo || mode !== "naviguer" && mode !== "dessiner") return;
    s.mode = s.outil === "selection" ? "naviguer" : mode;     // sans outil de tracé, il n'y a rien à dessiner
  };

  // Mode démo : outil et mode figés (cordon libre, dessiner), tout pointeur dessine. La sortie remet Sélectionner / Naviguer.
  s.activerDemo = (actif) => {
    s.demo = false;
    s.choisirOutil(actif ? "libre" : "selection");
    s.demo = !!actif;
    s.message = "";
  };

  // « Mark robot position » : un point clé lisse, avec le Z lu sur le robot, ajouté à la courbe en cours.
  s.ajouterPointCleBrouillon = ({ u, v, z_mm }) => {
    if (s.outil !== "courbe" || s.demo || !Number.isFinite(u) || !Number.isFinite(v)) return;
    const point = { u, v, type: "lisse", rayon_mm: 0, ...(Number.isFinite(z_mm) ? { z_mm } : {}) };
    const pointsCles = [...(s.brouillon ? s.brouillon.pointsCles : []), point];
    s.brouillon = majCourbe({ outil: "courbe", pointsCles, ferme: s.brouillon ? s.brouillon.ferme : false });
  };

  // Courbe en cours : fermer (3 points au moins) / ouvrir, et retirer le dernier point.
  s.fermerBrouillon = (ferme) => {
    const b = s.brouillon;
    if (!b || b.outil !== "courbe" || (ferme && b.pointsCles.length < 3)) return;
    b.ferme = !!ferme; majCourbe(b);
  };
  s.retirerDernierPointBrouillon = () => {
    const b = s.brouillon;
    if (!b || b.outil !== "courbe") return;
    b.pointsCles = b.pointsCles.slice(0, -1);
    if (b.pointsCles.length < 3) b.ferme = false;
    if (!b.pointsCles.length) s.brouillon = null; else majCourbe(b);
  };

  s.annulerBrouillon = () => { s.brouillon = null; abandonnerDessins(); };

  s.validerBrouillon = () => {
    const b = s.brouillon;
    if (!b) return { ok: false, message: "No path to confirm" };
    let points = b.points, elements;
    if (b.outil === "point") {
      elements = points.map(([x, y]) => ({ type: "point", x, y }));
    } else if (b.outil === "courbe") {
      if (b.pointsCles.length < 2) return { ok: false, message: "A curve needs at least 2 points" };
      if (!points.length) return { ok: false, message: "A curve needs at least 2 distinct points" };
      elements = [{ type: "cordon", forme: "courbe", chemin: points, params: { points_cles: b.pointsCles.map((k) => ({ ...k })), ferme: b.ferme } }];
    } else if (b.outil === "libre") {
      if (points.length < 2 || longueurChemin(points) < 1) return { ok: false, message: "Path too short: draw at least 1 mm" };
      elements = [{ type: "cordon", forme: "libre", chemin: points, params: {} }];
    } else {
      if (!b.forme) return { ok: false, message: "Path too short: draw at least 1 mm" };
      points = b.forme.chemin;
      elements = [{ type: "cordon", forme: b.forme.forme, chemin: b.forme.chemin, params: b.forme.params }];
    }
    const hors = pointsHorsPlateau(points, s.plateau.largeur, s.plateau.profondeur);
    if (hors.length) {
      const liste = hors.slice(0, 10).map((i) => i + 1).join(", ") + (hors.length > 10 ? " …" : "");
      return { ok: false, message: `path outside the table: points no. ${liste} (table ${Math.round(s.plateau.largeur)} × ${Math.round(s.plateau.profondeur)} mm)` };
    }
    s.brouillon = null; abandonnerDessins();
    s.message = "";
    return { ok: true, elements };
  };

  s.texteBandeau = () => {
    const b = s.brouillon;
    if (!b) return "";
    if (b.outil === "point") return `Dot · ${b.nb} dot${b.nb > 1 ? "s" : ""}`;
    if (b.outil === "courbe") return `Curve in progress · ${b.nb} point${b.nb > 1 ? "s" : ""}`;
    if (b.outil === "libre") return `${NOMS.libre} in progress · ${b.nb} points`;
    return `${NOMS[b.outil]} in progress`;
  };

  return s;
}
