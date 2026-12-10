// Canvas de l'Atelier : rendu SVG du plateau, des éléments, du brouillon et du robot.
// Unités du SVG = mm du plateau ; les marqueurs gardent une taille écran constante grâce à aPixelMm().
import { boiteVue, graduations } from "./plateau.js";
import { decimale } from "../../format.js";
import { rayonPoint, reglagesEffectifs, longueurChemin, poigneesElement, poigneePoint } from "./modele.js";
import { couleurTension, pointSurChemin, segmentsColores } from "./debit-trace.js";
import { poigneesProfil } from "./profils.js";
import { zoneRecouvrement } from "./recouvrement.js";
import { empreintePiece } from "./piece.js";
import { poigneeSous, geste as calculerGeste, cadreManip } from "./manip.js";
import { parcoursRemplissage } from "./remplissage.js";

const NS = "http://www.w3.org/2000/svg";
function noeud(tag, attrs = {}, texte) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (texte !== undefined) n.textContent = texte;
  return n;
}
const dChemin = (chemin) => chemin.map(([u, v], i) => `${i ? "L" : "M"}${u.toFixed(2)} ${v.toFixed(2)}`).join("");
const debutDe = (e) => (e.type === "point" ? [e.x, e.y] : e.chemin[0]);
const finDe = (e) => (e.type === "point" ? [e.x, e.y] : e.chemin[e.chemin.length - 1]);

// getManip() : objet à saisir à la souris (image importée, pièce posée) ou null ; voir atelier/manip.js.
export function monterCanvas(plateauEl, { getPause = () => false, getManip = () => null, getImage = () => null, onImage = () => false, getRelief = () => null, getRefus = () => [], getPinceau = () => null, getArrets = () => null, getPlateau, getProjet, getVue, getBrouillon, getPosition, getNoeud = () => -1, saisie, onChange = () => {}, onCurseur = () => {}, onMolette = () => {} }) {
  let curseurPlateau = null, anneau = null;      // anneau du pinceau de débit au curseur
  const svg = noeud("svg", { preserveAspectRatio: "xMidYMid meet", role: "img", "aria-label": "Drawing table" });
  plateauEl.append(svg);

  // Millimètres par pixel écran : sert à garder les marqueurs, numéros et textes à taille constante.
  function aPixelMm() {
    const larg = svg.getBoundingClientRect().width;
    const b = boiteVue(getPlateau(), getVue());
    return larg > 0 ? b.w / larg : 0.5;
  }

  function rendre() {
    const plateau = getPlateau(), vue = getVue(), { elements, selection, recette, groupe = [] } = getProjet().etat();
    const dansGroupe = new Set(groupe);
    const b = boiteVue(plateau, vue), px = aPixelMm();
    plateauEl.style.aspectRatio = `${plateau.largeur} / ${plateau.profondeur}`;
    plateauEl.style.setProperty("--ratio", String(plateau.largeur / plateau.profondeur));
    svg.setAttribute("viewBox", `${b.x} ${b.y} ${b.w} ${b.h}`);
    svg.replaceChildren();
    anneau = null;

    const defs = noeud("defs");
    const marqueur = noeud("marker", { id: "fl", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto" });
    marqueur.append(noeud("path", { d: "M0 1L9 5L0 9z", fill: "#98A7AE" }));
    defs.append(marqueur);
    svg.append(defs, noeud("rect", { x: 0, y: 0, width: plateau.largeur, height: plateau.profondeur, fill: "var(--surface)", "data-fond": "1" }));

    for (let u = 0; u <= plateau.largeur; u += 10) svg.append(noeud("line", { x1: u, y1: 0, x2: u, y2: plateau.profondeur, class: u % 50 === 0 ? "g2" : "g1" }));
    for (let v = 0; v <= plateau.profondeur; v += 10) svg.append(noeud("line", { x1: 0, y1: v, x2: plateau.largeur, y2: v, class: v % 50 === 0 ? "g2" : "g1" }));
    const piece = getProjet().etat().piece;
    if (piece) {                                   // la pièce sous le dessin : relief teinté selon la hauteur, puis contour
      const r = getRelief();
      if (r) {
        const q = r.grille;
        svg.append(noeud("image", { href: r.url, x: q.u0, y: q.v0, width: q.nx * q.pas, height: q.ny * q.pas, preserveAspectRatio: "none",
          class: "relief", transform: `translate(${piece.pose.u} ${piece.pose.v}) rotate(${piece.pose.angle_deg})` }));
      }
      svg.append(noeud("path", { d: `${dChemin(empreintePiece(piece))}Z`, class: "empreinte" }));
    }
    const image = getImage();
    if (image) {                                   // image importée en transparence, formes détectées (choisies en couleur)
      svg.append(noeud("image", { href: image.url, x: image.u - image.largeur_mm / 2, y: image.v - image.hauteur_mm / 2,
        width: image.largeur_mm, height: image.hauteur_mm, preserveAspectRatio: "none", class: "image-importee" }));
      for (const c of image.contours) svg.append(noeud("path", { d: `${dChemin(c.points)}Z`, class: c.choisi ? "forme-image choisie" : "forme-image" }));
    }
    const manip = getManip();
    if (manip) {                                   // cadre de l'objet saisissable : poignées d'angle (taille) ou de rotation
      const c = cadreManip(manip, px);
      svg.append(noeud("path", { d: `${dChemin(c.coins)}Z`, class: "cadre-manip" }));
      if (manip.echelle) for (const [u, v] of c.coins) svg.append(noeud("rect", { x: u - 5 * px, y: v - 5 * px, width: 10 * px, height: 10 * px, class: "poignee-manip" }));
      if (manip.rotation) {
        svg.append(noeud("path", { d: dChemin([c.milieuHaut, c.rotation]), class: "cadre-manip" }));
        svg.append(noeud("circle", { cx: c.rotation[0], cy: c.rotation[1], r: 7 * px, class: "poignee-manip rotation" }));
      }
    }
    const g = graduations(plateau.largeur, plateau.profondeur);
    const taillePolice = 10 * px;
    for (const u of g.u) svg.append(noeud("text", { x: u + 2 * px, y: b.y + b.h - 4 * px, class: "ax", "font-size": taillePolice }, String(u)));
    for (const v of g.v) svg.append(noeud("text", { x: b.x + 4 * px, y: v - 3 * px, class: "ax", "font-size": taillePolice }, String(v)));

    // déplacements à vide : de la fin d'un élément au début du suivant
    for (let i = 0; i + 1 < elements.length; i++) {
      const [u0, v0] = finDe(elements[i]), [u1, v1] = debutDe(elements[i + 1]);
      if (Math.hypot(u1 - u0, v1 - v0) > 0.5) svg.append(noeud("path", { d: dChemin([[u0, v0], [u1, v1]]), class: "vide", "marker-end": "url(#fl)" }));
    }

    for (const e of elements) {
      const choisi = e.id === selection || dansGroupe.has(e.id);
      if (e.type === "point") {
        const r = rayonPoint(reglagesEffectifs(e, recette).duree_s) * px;
        svg.append(noeud("circle", { cx: e.x, cy: e.y, r, class: "pt", "data-id": e.id, style: `fill:${couleurTension(reglagesEffectifs(e, recette).debit_v)}` }));
        if (choisi) svg.append(noeud("circle", { cx: e.x, cy: e.y, r: r + 5 * px, class: "pt-sel" }));
      } else {
        const d = dChemin(e.chemin);
        if (choisi) svg.append(noeud("path", { d, class: "tr-sel", "data-id": e.id }));            // halo de sélection
        const { passes } = parcoursRemplissage(e, elements);
        if (passes.length && !e.remplissage.contour) {
          svg.append(noeud("path", { d, class: "tr-contour-seul" }));                              // contour non dosé : le bord de la zone
        } else {
          // zone de recouvrement d'une forme fermée : bande sous le tracé, bornes marquées sur l'élément sélectionné
          const zone = zoneRecouvrement(e, recette);
          if (zone) {
            svg.append(noeud("path", { d: dChemin(zone), class: choisi ? "tr-recouvrement sel" : "tr-recouvrement" }));
            if (choisi) for (const [u, v] of [zone[0], zone[zone.length - 1]]) svg.append(noeud("circle", { cx: u, cy: v, r: 4 * px, class: "borne-recouvrement" }));
          }
          const profil = e.profil || { type: "constant", debit_v: reglagesEffectifs(e, recette).debit_v };
          for (const g of segmentsColores(e.chemin, profil, longueurChemin(e.chemin))) {
            svg.append(noeud("path", { d: dChemin(g.points), class: "tr-col", style: `stroke:${couleurTension(g.v)}` }));
          }
        }
        // passes de remplissage : débit de base, constant ; un appui dessus sélectionne la forme
        const couleurRempl = couleurTension(reglagesEffectifs(e, recette).debit_v);
        for (const pa of passes) svg.append(noeud("path", { d: dChemin(pa), class: "tr-rempl", style: `stroke:${couleurRempl}`, "data-id": e.id }));
        svg.append(noeud("path", { d, class: "touche-zone", "data-id": e.id }));
      }
    }

    for (const r of getRefus()) svg.append(noeud("circle", { cx: r.u, cy: r.v, r: 7 * px, class: "refus" }));

    // poignées de l'élément sélectionné : début/fin d'un cordon ; points clés d'une courbe (rond = lisse, carré = coin) et
    // flèche de rayon des coins (tirer vers l'intérieur = arrondi plus grand)
    const choisi = elements.find((e) => e.id === selection);
    if (choisi && choisi.type === "point") {                                    // anneau de durée : tirer la poignée = durée plus longue
      const [hu, hv] = poigneePoint(choisi, recette), t = 12 * px;
      svg.append(noeud("circle", { cx: choisi.x, cy: choisi.y, r: hu - choisi.x, class: "anneau-duree" }));
      svg.append(noeud("circle", { cx: hu, cy: hv, r: t * 0.55, class: "hd rayon", "data-id": `${choisi.id}#d` }));
    }
    if (choisi && choisi.type === "cordon") {
      const t = 12 * px;
      for (const h of poigneesElement(choisi, px)) {
        if (h.forme === "lisse") svg.append(noeud("circle", { cx: h.u, cy: h.v, r: t / 2, class: "hd", "data-id": h.id }));
        else if (h.forme === "rayon") {
          const k = choisi.params.points_cles[Number(h.id.split("#r")[1])];
          svg.append(noeud("line", { x1: k.u, y1: k.v, x2: h.u, y2: h.v, class: "rayon-lien" }));
          const a = Math.atan2(k.v - h.v, k.u - h.u);                              // pointe vers le sommet
          const tri = [[1.1, 0], [-0.8, 0.8], [-0.8, -0.8]].map(([x, y]) => `${h.u + t * 0.6 * (x * Math.cos(a) - y * Math.sin(a))},${h.v + t * 0.6 * (x * Math.sin(a) + y * Math.cos(a))}`).join(" ");
          svg.append(noeud("polygon", { points: tri, class: "hd rayon", "data-id": h.id }));
        } else if (h.forme === "amplitude" || h.forme === "periode") {            // losange = amplitude, chevron = période
          const d = h.forme === "amplitude" ? [[0, -1], [1, 0], [0, 1], [-1, 0]] : [[-0.6, -1], [0.8, 0], [-0.6, 1], [-0.2, 0]];
          svg.append(noeud("polygon", { points: d.map(([x, y]) => `${h.u + x * t * 0.6},${h.v + y * t * 0.6}`).join(" "), class: "hd rayon", "data-id": h.id }));
        } else if (h.forme === "taille") {                                          // taille du cercle / de la spirale
          svg.append(noeud("circle", { cx: h.u, cy: h.v, r: t * 0.6, class: "hd rayon", "data-id": h.id }));
        } else svg.append(noeud("rect", { x: h.u - t / 2, y: h.v - t / 2, width: t, height: t, class: "hd", "data-id": h.id }));
      }
    }

    // arrêts de hauteur de l'élément sélectionné : Z enregistré en étiquette ; pendant l'assistant, anneau sur l'arrêt courant
    const arrets = getArrets();
    if (arrets) {
      arrets.liste.forEach((a, i) => {
        if (i === arrets.courant) {
          svg.append(noeud("circle", { cx: a.u, cy: a.v, r: 14 * px, class: "arret-courant" }));
          svg.append(noeud("circle", { cx: a.u, cy: a.v, r: 3 * px, class: "arret-centre" }));
        } else if (arrets.courant >= 0) svg.append(noeud("circle", { cx: a.u, cy: a.v, r: 4 * px, class: "arret" }));
        if (a.z !== null) svg.append(noeud("text", { x: a.u + 10 * px, y: a.v - 10 * px, class: "z-label", "font-size": 11 * px }, `Z ${decimale(a.z, 1)}`));
      });
    }

    // repères du profil de débit sur le cordon sélectionné : mêmes numéros que dans le graphique, tension en couleur
    if (choisi && choisi.type === "cordon") {
      const profil = choisi.profil || { type: "constant", debit_v: reglagesEffectifs(choisi, recette).debit_v };
      for (const [i, f, v] of poigneesProfil(profil)) {
        const P = pointSurChemin(choisi.chemin, f), A = pointSurChemin(choisi.chemin, Math.max(0, f - 0.01)), B = pointSurChemin(choisi.chemin, Math.min(1, f + 0.01));
        let tx = B[0] - A[0], ty = B[1] - A[1];
        const n = Math.hypot(tx, ty) || 1; tx /= n; ty /= n;
        let nx = -ty, ny = tx; if (ny < 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; }
        const actif = i === getNoeud(), d = (actif ? 26 : 22) * px, Q = [P[0] + nx * d, P[1] + ny * d];
        const couleur = couleurTension(v);
        svg.append(noeud("path", { d: dChemin([P, Q]), class: "nd-lien" }));
        svg.append(noeud("circle", { cx: P[0], cy: P[1], r: 4 * px, class: "nd-pt", style: `fill:${couleur}` }));
        svg.append(noeud("circle", { cx: Q[0], cy: Q[1], r: (actif ? 11 : 9) * px, class: actif ? "nd-badge sel" : "nd-badge", style: `stroke:${couleur}` }));
        svg.append(noeud("text", { x: Q[0], y: Q[1] + 3.5 * px, class: actif ? "nd-txt sel" : "nd-txt", "font-size": 10 * px }, String(i + 1)));
      }
    }

    // numéros d'ordre au-dessus du début de chaque élément
    elements.forEach((e, i) => {
      const [u, v] = debutDe(e), y = v - 20 * px;
      svg.append(noeud("circle", { cx: u, cy: y, r: 11 * px, class: e.id === selection || dansGroupe.has(e.id) ? "nb sel" : "nb" }));
      svg.append(noeud("text", { x: u, y: y + 4 * px, class: "nbt", "font-size": 11 * px }, String(i + 1)));
    });

    // brouillon (pointillés, rien n'est pris en compte avant la validation)
    const br = getBrouillon();
    if (br) {
      if (br.outil === "courbe") for (const k of br.pointsCles) svg.append(noeud("circle", { cx: k.u, cy: k.v, r: 5 * px, class: "brouillon-pt" }));
      if (br.outil === "texte") {                       // un tracé par trait (jamais reliés entre eux), les points de dosage en ronds
        for (const t of br.traits) if (t.length > 1) svg.append(noeud("path", { d: dChemin(t), class: "brouillon" }));
        for (const [u, v] of br.pointsDoses) svg.append(noeud("circle", { cx: u, cy: v, r: 4 * px, class: "brouillon-pt" }));
        svg.append(noeud("circle", { cx: br.origine[0], cy: br.origine[1], r: 3 * px, class: "brouillon-pt" }));
      } else if (br.outil === "point") for (const [u, v] of br.points) svg.append(noeud("circle", { cx: u, cy: v, r: 9 * px, class: "brouillon-pt" }));
      else if (br.points.length > 1) svg.append(noeud("path", { d: dChemin(br.points), class: "brouillon" }));
      else svg.append(noeud("circle", { cx: br.points[0][0], cy: br.points[0][1], r: 4 * px, class: "brouillon-pt" }));
    }
    // cadre de sélection en cours (Select : glisser sur le vide)
    const c = saisie.cadre;
    if (c) svg.append(noeud("rect", { x: c.u0, y: c.v0, width: c.u1 - c.u0, height: c.v1 - c.v0, class: "cadre-sel" }));

    // position du robot
    const pos = getPosition();
    if (pos) {
      const [u, v] = pos, r = 10 * px;
      const robot = noeud("g", { class: "rob" });
      robot.append(noeud("circle", { cx: u, cy: v, r }), noeud("path", { d: `M${u - 1.9 * r} ${v}h${3.8 * r}M${u} ${v - 1.9 * r}v${3.8 * r}` }));
      svg.append(robot, noeud("text", { x: u + 2.6 * r, y: v - 0.4 * r, class: "robt", "font-size": 10 * px }, "robot"));
    }
  }

  // ---------------------------------------------------------------- événements pointer (stylet, doigt, souris)
  function versPlateau(e) {
    const m = svg.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }
  const dernier = new Map();           // id du pointeur -> dernière position écran (pour du/dv en mm indépendants de la vue)

  function transmettre(phase, e, coalesce) {
    const [u, v] = versPlateau(coalesce);
    const mm = aPixelMm();
    const avant = dernier.get(e.pointerId) || { x: coalesce.clientX, y: coalesce.clientY };
    const cible = e.target && e.target.closest ? e.target.closest("[data-id]") : null;
    saisie.pointeur({
      phase, id: e.pointerId, type: e.pointerType === "pen" ? "pen" : e.pointerType === "touch" ? "touch" : "mouse",
      u, v, du: (coalesce.clientX - avant.x) * mm, dv: (coalesce.clientY - avant.y) * mm,
      px: coalesce.clientX, py: coalesce.clientY, mm, cible: cible ? cible.getAttribute("data-id") : null,
      shift: !!e.shiftKey, bouton: phase === "down" && e.pointerType === "mouse" ? e.button : 0,
    });
    dernier.set(e.pointerId, { x: coalesce.clientX, y: coalesce.clientY });
  }

  svg.addEventListener("pointerdown", (e) => {
    if (plateauEl.closest(".verrou")) return;                   // exécution en cours : le plateau est verrouillé
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;   // bouton du milieu : déplace la vue
    e.preventDefault();
    const milieu = e.pointerType === "mouse" && e.button === 1;      // déplace la vue : ne saisit ni objet ni contour d'image
    const manip = milieu ? null : getManip();
    if (manip) {                                   // objet saisissable : un élément dessiné dessus garde la priorité
      const cible = e.target && e.target.closest ? e.target.closest("[data-id]") : null;
      const [u, v] = versPlateau(e), prise = cible ? null : poigneeSous(manip, u, v, aPixelMm());
      if (prise) {
        try { svg.setPointerCapture(e.pointerId); } catch (_) { /* déjà relâché */ }
        enManip = { id: e.pointerId, prise, depart: [u, v], etat: manip.etat(), bouge: false, manip };
        if (manip.debut) manip.debut();
        return;
      }
    }
    if (getPause()) return;                         // pièce ou image en cours de placement : pas de dessin
    if (getImage() && !milieu) {                              // image en cours d'import : un appui choisit / écarte une forme, ne dessine pas
      const [u, v] = versPlateau(e);
      if (onImage(u, v)) { onChange(); return; }
    }
    try { svg.setPointerCapture(e.pointerId); } catch (_) { /* pointeur déjà relâché */ }
    dernier.delete(e.pointerId);
    transmettre("down", e, e);
    onChange();
  });
  // Curseur du pinceau : il montre ce qu'on va peindre AVANT d'appuyer. Disque plein jusqu'à la dureté (le débit y est
  // appliqué en entier), puis fondu jusqu'au bord (transition) ; cercle pointillé = limite de la dureté, trait plein = taille.
  const idDegrade = `degrade-pinceau-${Math.random().toString(36).slice(2, 8)}`;
  function majAnneau() {
    const pinceau = getPinceau();
    if (!pinceau || !curseurPlateau) { if (anneau) { anneau.g.remove(); anneau = null; } return; }
    if (!anneau || !anneau.g.isConnected) {
      const g = noeud("g", { class: "curseur-pinceau" }), defs = noeud("defs"), degrade = noeud("radialGradient", { id: idDegrade });
      const arrets = [0, 1, 2].map(() => noeud("stop", { "stop-color": "currentColor" }));
      degrade.append(...arrets); defs.append(degrade);
      const disque = noeud("circle", { fill: `url(#${idDegrade})`, class: "disque-pinceau" });
      const bord = noeud("circle", { class: "anneau-pinceau" }), durete = noeud("circle", { class: "anneau-durete" });
      g.append(defs, disque, durete, bord); svg.append(g);
      anneau = { g, arrets, cercles: [disque, durete, bord] };
    }
    const d = Math.min(1, Math.max(0, pinceau.durete ?? 0.5)), [u, v] = curseurPlateau, r = pinceau.rayonMm;
    const [a0, a1, a2] = anneau.arrets;
    a0.setAttribute("offset", "0"); a0.setAttribute("stop-opacity", "0.45");
    a1.setAttribute("offset", String(d)); a1.setAttribute("stop-opacity", "0.45");
    a2.setAttribute("offset", "1"); a2.setAttribute("stop-opacity", "0");
    const [disque, cercleDurete, bord] = anneau.cercles;
    for (const c of [disque, bord, cercleDurete]) { c.setAttribute("cx", u); c.setAttribute("cy", v); }
    disque.setAttribute("r", r); bord.setAttribute("r", r); cercleDurete.setAttribute("r", Math.max(0.01, d * r));
    cercleDurete.style.display = d > 0.02 && d < 0.98 ? "" : "none";
  }
  let enManip = null;                              // saisie en cours d'un objet (image, pièce)
  svg.addEventListener("pointermove", (e) => {
    if (enManip && e.pointerId === enManip.id) {
      const p = versPlateau(e), mm = aPixelMm();
      if (Math.hypot(p[0] - enManip.depart[0], p[1] - enManip.depart[1]) > 3 * mm) enManip.bouge = true;
      if (enManip.bouge) { enManip.manip.appliquer(calculerGeste(enManip.prise, enManip.etat, enManip.depart, p)); onChange(); }
      return;
    }
    curseurPlateau = versPlateau(e); majAnneau();
    onCurseur(versPlateau(e));
    if (!dernier.has(e.pointerId)) return;                     // survol sans appui : seulement le curseur
    const lots = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
    for (const c of lots.length ? lots : [e]) transmettre("move", e, c);
    onChange();
  });
  const fin = (phase) => (e) => {
    if (enManip && e.pointerId === enManip.id) {
      const m = enManip; enManip = null;
      if (m.manip.fin) m.manip.fin();
      if (!m.bouge && phase === "up" && m.prise === "deplacer" && m.manip.toucher) m.manip.toucher(...m.depart);   // appui sans glisser
      onChange();
      return;
    }
    if (!dernier.has(e.pointerId)) return;
    transmettre(phase, e, e);
    dernier.delete(e.pointerId);
    onChange();
  };
  svg.addEventListener("pointerup", fin("up"));
  svg.addEventListener("pointercancel", fin("cancel"));
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    onMolette(Math.exp(-e.deltaY * 0.0015), versPlateau(e));
  }, { passive: false });
  svg.addEventListener("contextmenu", (e) => e.preventDefault());

  return { rendre: () => { rendre(); majAnneau(); }, svg, aPixelMm };
}
