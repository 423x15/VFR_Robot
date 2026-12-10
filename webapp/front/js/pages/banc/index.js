// Écran Banc : sous-navigation à gauche, une sous-page à la fois (route #/banc/<sous-page>).
import { SOUS_PAGES, hashPour } from "../../router.js";
import { monterBientot } from "../bientot.js";

const LIBELLES = {
  miseenroute: "Start-up", calibration: "Calibration",
  hauteurs: "Heights and speeds", aiguille: "Needle", jonction: "Seam ramp", reseau: "Network and wiring", acces: "Access",
};
// Sous-pages ; une sous-page absente de cette liste affiche le gabarit « bientôt ».
const MODULES = {
  miseenroute: () => import("./miseenroute.js"),
  calibration: () => import("./calibration.js"),
  hauteurs: () => import("./hauteurs.js"),
  aiguille: () => import("./aiguille.js"),
  jonction: () => import("./jonction.js"),
  reseau: () => import("./reseau.js"),
  acces: () => import("./acces.js"),
};

export function monter(conteneur, contexte) {
  const courante = contexte.sous || "miseenroute";
  const racine = document.createElement("div");
  racine.className = "banc";
  const sub = document.createElement("nav");
  sub.className = "sub";
  SOUS_PAGES.banc.forEach((s, i) => {
    const a = document.createElement("a");
    a.href = hashPour("banc", s);
    a.className = s === courante ? "on" : "";
    const n = document.createElement("i"); n.textContent = String(i + 1);
    a.append(n, LIBELLES[s]);
    sub.append(a);
  });
  const contenu = document.createElement("div");
  contenu.className = "contenu";
  racine.append(sub, contenu);
  conteneur.replaceChildren(racine);

  let demonter = () => {};
  let actif = true;
  (async () => {
    if (!MODULES[courante]) { demonter = monterBientot(contenu, LIBELLES[courante]); return; }
    const module = await MODULES[courante]();
    if (actif) demonter = module.monter(contenu, contexte) || (() => {});
  })();
  return () => { actif = false; demonter(); conteneur.replaceChildren(); };
}
