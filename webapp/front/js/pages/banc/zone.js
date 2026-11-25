// Banc › Zone de travail : limites X/Y du plateau utilisé (réductibles) ; la calibration reste la référence.
import { el, champNombre } from "../../dom.js";
import { decimale } from "../../format.js";

export function validerZone(l) {
  const v = [l.x_min, l.x_max, l.y_min, l.y_max];
  if (!v.every((n) => typeof n === "number" && Number.isFinite(n))) return "Saisir des nombres pour les quatre limites.";
  if (l.x_min >= l.x_max) return "X min doit être plus petit que X max.";
  if (l.y_min >= l.y_max) return "Y min doit être plus petit que Y max.";
  return null;
}

const SVG = "http://www.w3.org/2000/svg";

function apercu(zone, plateau) {
  // plateau : {largeur, profondeur} en mm ; zone : limites saisies. Le cadre dessiné est le plateau, le pointillé la zone.
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${plateau.largeur} ${plateau.profondeur}`);
  svg.setAttribute("class", "mini"); svg.style.cssText = "width:100%;max-height:200px;background:var(--surface);border:1px solid var(--border-strong)";
  const r = document.createElementNS(SVG, "rect");
  const x = Math.max(0, zone.x_min), y = Math.max(0, zone.y_min);
  r.setAttribute("x", x); r.setAttribute("y", y);
  r.setAttribute("width", Math.max(0, Math.min(plateau.largeur, zone.x_max) - x));
  r.setAttribute("height", Math.max(0, Math.min(plateau.profondeur, zone.y_max) - y));
  r.setAttribute("fill", "none"); r.setAttribute("stroke", "var(--accent)");
  r.setAttribute("stroke-width", Math.max(plateau.largeur, plateau.profondeur) / 100); r.setAttribute("stroke-dasharray", "6 4");
  svg.append(r);
  return svg;
}

export function monter(conteneur, { appeler }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Zone de travail"));
  const deux = el("div", "deux");
  const gauche = el("div", "");
  const zoneApercu = el("div", "");
  const bandeau = el("div", "alerte warn", "Aucune calibration : zone limitée par les valeurs ci-dessous.");
  bandeau.style.marginBottom = "12px";
  const champs = {
    x_min: champNombre("X min", "", "mm", "1"), x_max: champNombre("X max", "", "mm", "1"),
    y_min: champNombre("Y min", "", "mm", "1"), y_max: champNombre("Y max", "", "mm", "1"),
  };
  const btn = el("button", "btn sm pri", "Enregistrer"); btn.type = "button";
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  gauche.append(bandeau, ...Object.values(champs).map((c) => c.ligne), btn,
    el("p", "hint", "Réduire la zone limite le dessin et les tracés, par exemple pour un plateau plus petit. La calibration reste la référence."), msg);
  deux.append(gauche, zoneApercu);
  carte.append(deux);
  conteneur.replaceChildren(carte);

  let plateau = { largeur: 400, profondeur: 400 };
  const lire = () => Object.fromEntries(Object.entries(champs).map(([k, c]) => [k, parseFloat(c.champ.value)]));
  const montrer = (texte, ok = false) => { msg.textContent = texte || ""; msg.className = "alerte " + (ok ? "ok" : "err"); msg.style.display = texte ? "" : "none"; };
  const redessiner = () => { const z = lire(); if (!validerZone(z)) zoneApercu.replaceChildren(apercu(z, plateau)); };

  Promise.all([appeler("/api/config"), appeler("/api/calibration")]).then(([cfg, c]) => {
    for (const k of Object.keys(champs)) champs[k].champ.value = cfg.limites[k];
    const cal = c.calibration;
    if (cal) {
      plateau = { largeur: cal.largeur_mm, profondeur: cal.profondeur_mm };
      bandeau.className = "alerte ok";
      bandeau.textContent = `Plateau calibré · ${decimale(cal.largeur_mm)} × ${decimale(cal.profondeur_mm)} mm`;
    }
    redessiner();
  }).catch((e) => montrer(e.message));

  for (const c of Object.values(champs)) c.champ.addEventListener("input", redessiner);
  btn.addEventListener("click", async () => {
    const z = lire();
    const erreur = validerZone(z);
    if (erreur) { montrer(erreur); return; }
    try { await appeler("/api/config", { methode: "PUT", corps: { limites: z } }); montrer("Zone enregistrée.", true); }
    catch (e) { montrer(e.message); }
  });
  return () => {};
}
