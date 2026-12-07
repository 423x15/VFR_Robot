// « Check position with robot » pour une pièce ou une image : le robot va au coin A puis au coin B de l'objet, la pointe juste
// au-dessus de la surface, pour que l'opérateur fasse glisser puis tourner l'objet réel jusqu'à ce qu'il corresponde au dessin.
// Chaque déplacement : d'abord à la hauteur de déplacement (XY à l'abri), puis descente verticale. Rien ne bouge sans « Area clear ».
import { el } from "../../dom.js";
import { monterPave } from "../manuel/pave.js";
import { raisonBloquee, attendreFinMouvement } from "./assistant-z.js";

export const HAUTEUR_VERIF_MM = 3;           // pointe juste au-dessus de la surface : on voit bien le coin sous la pointe

// Étapes de la vérification (pur) : [{nom, consigne, point}] pour les coins A et B donnés.
export function etapesVerif([a, b]) {
  return [
    { nom: "Point A, first corner", consigne: "Slide the real part under the tip.", point: a },
    { nom: "Point B, opposite corner", consigne: "Turn the real part until B is under the tip.", point: b },
  ];
}

export function monterVerifPosition(conteneur, { store, appeler, getCalibre, titre, coins, surface, getHauteurDeplacement, onFini, onFermer }) {
  const etapes = etapesVerif(coins);
  let index = 0, faites = new Set(), enCours = false, demonte = false;
  const racine = el("div", "bloc assistant");
  const liste = el("div", "etapes-verif"), msg = el("div", "alerte"); msg.hidden = true; msg.setAttribute("role", "status");
  const bAller = el("button", "btn pri", ""), bAutre = el("button", "btn sm", ""), bFini = el("button", "btn plein", "The part is in place");
  const bFermer = el("button", "btn sm", "✕ Close");
  for (const b of [bAller, bAutre, bFini, bFermer]) b.type = "button";
  const zonePave = el("div", "zone-pave");
  const entete = el("div", "entete-el"); entete.append(el("h4", "", titre), bFermer);
  racine.append(entete, liste, el("div", "rangee"), msg, zonePave, bFini);
  racine.children[2].append(bAutre, bAller);
  conteneur.append(racine);
  const pave = monterPave(zonePave, { store, axes: "z" });
  racine.insertBefore(pave.caseZone, liste);
  pave.caseZone.addEventListener("change", () => rendre());
  const montrer = (t, g = "ok") => { msg.hidden = !t; msg.textContent = t || ""; msg.className = "alerte " + g; };

  async function bouger(corps) {
    await appeler("/api/aller-a", { methode: "POST", corps: { ...surface(), ...corps } });
    const fin = await attendreFinMouvement(() => appeler("/robot/etat"));
    if (!fin.ok) throw new Error(fin.erreur);
  }
  async function aller(i) {
    const raison = raisonBloquee(store.courant(), getCalibre(), pave.zoneLibre());
    if (raison) { montrer(raison, "warn"); return; }
    if (enCours) return;
    index = i; enCours = true; montrer("The robot is moving…", "warn"); rendre();
    const [u, v] = etapes[i].point;
    try {
      await bouger({ u, v, hauteur_deplacement_mm: getHauteurDeplacement() });
      if (demonte) return;
      const encore = raisonBloquee(store.courant(), getCalibre(), pave.zoneLibre());   // case décochée pendant le trajet : on ne descend pas
      if (encore) throw new Error(`Stopped above the point at travel height: ${encore}`);
      await bouger({ u, v, hauteur_mm: HAUTEUR_VERIF_MM });
      if (demonte) return;
      faites.add(i);
      montrer(`${etapes[i].nom}: ${etapes[i].consigne}`);
    } catch (e) { if (!demonte) montrer(e.message || String(e), "err"); }
    finally { enCours = false; if (!demonte) rendre(); }
  }
  async function terminer() {
    if (enCours) return;
    if (faites.size && !pave.zoneLibre()) { montrer("Tick “Area clear” so the robot can go back up first.", "warn"); return; }
    enCours = true; rendre();
    try {                                                        // on remonte à la hauteur de déplacement avant de fermer
      if (faites.size) {
        const [u, v] = etapes[index].point;
        await bouger({ u, v, hauteur_deplacement_mm: getHauteurDeplacement() });
      }
      if (!demonte) onFini();
    } catch (e) { if (!demonte) { montrer(e.message || String(e), "err"); enCours = false; rendre(); } }
  }

  function rendre() {
    if (demonte) return;
    liste.replaceChildren(...etapes.map((e, i) => {
      const l = el("div", "etape" + (faites.has(i) ? " fait" : "") + (i === index ? " on" : ""));
      const t = el("div", "", e.nom); t.append(el("small", "", e.consigne));
      l.append(el("b", "", String(i + 1)), t);
      return l;
    }));
    const raison = raisonBloquee(store.courant(), getCalibre(), pave.zoneLibre());
    const suivant = faites.has(0) ? 1 : 0;
    bAller.textContent = `Go to point ${suivant ? "B" : "A"}`;
    bAutre.textContent = suivant ? "‹ Point A" : "";
    bAutre.hidden = !suivant;
    bAller.disabled = bAutre.disabled = enCours || !!raison;
    bFini.disabled = enCours || faites.size < 2;
    bFini.className = faites.size === 2 ? "btn pri plein" : "btn plein";
    if (!enCours && (msg.hidden || msg.classList.contains("warn"))) montrer(raison || "", "warn");
  }
  bAller.addEventListener("click", () => aller(faites.has(0) ? 1 : 0));
  bAutre.addEventListener("click", () => aller(0));
  bFini.addEventListener("click", terminer);
  bFermer.addEventListener("click", () => onFermer());
  rendre();
  return { rendre, demonter() { demonte = true; pave.demonter(); racine.remove(); } };
}
