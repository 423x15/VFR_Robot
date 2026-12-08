// Banc › Calibration : relevé de trois coins du plateau. Un clic sur un coin ouvre une étape guidée avec le pavé de
// déplacement : on amène la pointe au coin, AU CONTACT du plateau, puis « Record corner » : X, Y et Z. Les trois Z donnent le
// zéro du plateau (un plan, services/plateau.py) : les hauteurs de l'Atelier se règlent ensuite en mm au-dessus du plateau.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { monterPave } from "../manuel/pave.js";
import { monterAnimationZero } from "./animation-zero.js";

export const NOMS_COINS = ["arriere_gauche", "arriere_droit", "avant_gauche"];
const LIBELLES = { arriere_gauche: "Rear-left corner", arriere_droit: "Rear-right corner", avant_gauche: "Front-left corner" };
const CONSIGNES = { arriere_gauche: "rear-left", arriere_droit: "rear-right", avant_gauche: "front-left" };

const coinValide = (c) => Array.isArray(c) && [2, 3].includes(c.length) && c.every((v) => typeof v === "number" && Number.isFinite(v));

export function coinsComplets(coins) {
  return NOMS_COINS.every((n) => coinValide(coins[n]));
}

export const INCLINAISON_ALERTE_MM = 1;
// État affiché : dimensions, et zéro du plateau mesuré (inclinaison) ou non.
export function resumeCalibration(c, inclinaison = null) {
  if (!c) return { texte: "No calibration saved", niveau: "warn" };
  const dims = `Table calibrated · ${decimale(c.largeur_mm)} × ${decimale(c.profondeur_mm)} mm`;
  if (!c.plan_z || !Number.isFinite(inclinaison)) {
    return { texte: `${dims} · table zero not measured: press Measure the needle height below`, niveau: "warn" };
  }
  const penche = inclinaison > INCLINAISON_ALERTE_MM;
  return { texte: `${dims} · table zero measured · tilt ${decimale(inclinaison, 2)} mm over the table` +
    (penche ? ": check that the table is level and that the tip touched it at each corner" : ""), niveau: penche ? "warn" : "ok" };
}

// Position du robot -> coin à enregistrer (X, Y et Z : pointe au contact du plateau). Rien n'est enregistré si illisible.
export function positionCoin(p) {
  if (!p || p.erreur || !Number.isFinite(p.x_mm) || !Number.isFinite(p.y_mm) || !Number.isFinite(p.z_mm)) {
    return { erreur: "Robot position unreadable: " + ((p && p.erreur) || "X/Y/Z missing") };
  }
  if (p.perime) return { erreur: "The robot is still moving: wait for it to stop, then record the corner." };
  return { xyz: [p.x_mm, p.y_mm, p.z_mm] };
}

// Coins de la calibration enregistrée (relus du serveur) : affichés au chargement de la page, au lieu de « not recorded ».
export function coinsEnregistres(c) {
  const brut = (c && c.coins_robot) || {};
  const sortie = {};
  for (const n of NOMS_COINS) if (coinValide(brut[n])) sortie[n] = brut[n];
  return sortie;
}

export function texteCoin(xyz) {
  return `X ${decimale(xyz[0])}  Y ${decimale(xyz[1])}` + (xyz.length > 2 ? `  Z ${decimale(xyz[2], 2)}` : "");
}

export function consigneCoin(nom) {
  const c = CONSIGNES[nom];
  return c ? `Move the tip to the ${c} corner, then lower it until it just touches the table (1 mm steps, then 0.1 mm: ` +
    "a sheet of paper should just drag). Press Record corner." : "";
}

// ---- Mesure du zéro seul : le plateau ne bouge pas, ses coins XY restent. Après un changement d'aiguille, le robot va
// lui-même au-dessus de chaque coin enregistré (POST /api/calibration/aller-coin) et l'opérateur ne règle que Z.
export const peutMesurerZSeul = (c) => NOMS_COINS.every((n) => {
  const p = c && c.coins_robot && c.coins_robot[n];
  return Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
});
export const coinSuivantZ = (mesures) => NOMS_COINS.find((n) => !Number.isFinite(mesures[n])) || null;
// Z le plus haut déjà mesuré (le plus petit : Z+ fait descendre) : le robot arrive au coin suivant au-dessus de lui.
export function zReferenceMesure(mesures) {
  const zs = NOMS_COINS.map((n) => mesures[n]).filter(Number.isFinite);
  return zs.length ? Math.min(...zs) : null;
}
export const TOLERANCE_COIN_MM = 1;
// Position lue -> Z du coin, si la pointe est bien au-dessus du coin enregistré et à l'arrêt.
export function verifierAuCoin(p, [x, y]) {
  const r = positionCoin(p);
  if (r.erreur) return r;
  if (Math.abs(p.x_mm - x) > TOLERANCE_COIN_MM || Math.abs(p.y_mm - y) > TOLERANCE_COIN_MM) {
    return { erreur: `The tip is not above the corner (X ${decimale(p.x_mm)} Y ${decimale(p.y_mm)} instead of X ${decimale(x)} Y ${decimale(y)}): press Go to corner again.` };
  }
  return { z: p.z_mm };
}

// Section « Needle height » : mesure guidée des trois Z. `getCalib()` = calibration enregistrée ; `apres(calib)` après l'enregistrement.
function monterMesureZ(racine, { appeler, store, animation, getCalib, apres, montrer }) {
  const aide = el("p", "", "The table does not move: its corners are kept. After changing the needle, only the height is measured again. " +
    "The robot goes to each corner by itself; you lower the needle until it touches the table.");
  aide.className = "consigne-zero";
  const cote = el("label", "securite"), zoneLibre = el("input"); zoneLibre.type = "checkbox";
  cote.append(zoneLibre, el("span", "", "Area clear, hand on the emergency stop"));
  const bDebut = el("button", "btn sm pri", "Measure the needle height"); bDebut.type = "button";
  bDebut.title = "The old table zero is cleared, then the robot goes to the three corners one after the other";
  const lignes = {}, refaire = {}, liste = el("div", "");
  for (const n of NOMS_COINS) {
    const ligne = el("div", "champ"), valeur = el("span", "mono hint", "—");
    const b = el("button", "btn sm", "Redo"); b.type = "button"; b.hidden = true;
    b.title = "Measure this corner again";
    b.addEventListener("click", () => { delete mesures[n]; afficher(); ouvrirCoin(n); });
    const droite = el("span", ""); droite.style.cssText = "display:flex;gap:8px;align-items:center;white-space:nowrap";
    droite.append(valeur, b);
    ligne.append(el("span", "", LIBELLES[n]), droite); liste.append(ligne); lignes[n] = valeur; refaire[n] = b;
  }
  const etape = el("div", "etape-coin"); etape.style.margin = "8px 0 12px"; etape.hidden = true;
  racine.append(aide, cote, bDebut, liste, etape);

  let mesures = null, pave = null;                  // mesures : null = pas de mesure en cours
  let jeton = 0;                                    // étape courante : une réponse arrivée après Cancel / Redo est ignorée
  const fermerPave = () => { if (pave) { pave.demonter(); pave = null; } };
  const afficher = () => {
    const enregistre = (n) => { const c = getCalib(), p = c && c.plan_z && c.coins_robot && c.coins_robot[n]; return p && p.length > 2 ? p[2] : null; };
    for (const n of NOMS_COINS) {
      const z = mesures ? mesures[n] : enregistre(n);           // hors mesure : les Z enregistrés
      lignes[n].textContent = Number.isFinite(z) ? `Z ${decimale(z, 2)}` : "—";
      lignes[n].className = Number.isFinite(z) ? "mono" : "mono hint";
      refaire[n].hidden = !(mesures && Number.isFinite(z));
    }
    bDebut.textContent = mesures ? "Start again" : "Measure the needle height";
  };
  const bouton = (texte, classe = "btn sm") => { const b = el("button", classe, texte); b.type = "button"; return b; };

  function ouvrirCoin(nom) {
    fermerPave();
    const monJeton = ++jeton;
    animation.montrerCoin(nom);
    const i = NOMS_COINS.indexOf(nom) + 1;
    const consigne = el("p", "hint", `Corner ${i} of 3: ${CONSIGNES[nom]}. Press Go: the robot rises, moves above the corner at travel height, then goes down above the table by itself.`);
    const bAller = bouton(`Go to the ${CONSIGNES[nom]} corner`, "btn sm pri"), bAnnuler = bouton("Cancel");
    const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
    actions.append(bAller, bAnnuler);
    etape.replaceChildren(consigne, actions); etape.hidden = false;
    bAnnuler.addEventListener("click", annuler);
    const bEnreg = bouton("Record Z", "btn sm pri"); bEnreg.hidden = true;
    actions.prepend(bEnreg);
    const zonePave = el("div", ""); actions.before(zonePave);
    bEnreg.addEventListener("click", () => enregistrerZ(nom));
    bAller.addEventListener("click", async () => {
      if (!zoneLibre.checked) { montrer("Tick “Area clear” before the robot moves."); return; }
      montrer("");
      fermerPave(); bEnreg.hidden = true;                  // jamais deux pavés : celui d'avant est démonté
      bAller.disabled = true;
      try {
        const r = await appeler("/api/calibration/aller-coin", { methode: "POST", corps: { coin: nom, z_reference_mm: zReferenceMesure(mesures) } });
        if (monJeton !== jeton) return;                   // Cancel / Redo pendant la requête : cette étape n'existe plus
        consigne.textContent = `The robot goes above the ${CONSIGNES[nom]} corner (Z ${decimale(r.z_mm, 1)}). When it has stopped, lower the needle ` +
          "with ▼ Down until it just touches the table (1 mm steps, then 0.1 mm: a sheet of paper should just drag), then press Record Z.";
        bAller.textContent = "Go again"; bAller.disabled = false; bAller.classList.remove("pri");
        bEnreg.hidden = false;
        pave = monterPave(zonePave, { store, axes: "z" });
      } catch (e) { if (monJeton === jeton) { bAller.disabled = false; montrer(e.message); } }
    });
  }

  async function enregistrerZ(nom) {
    try {
      const xy = getCalib().coins_robot[nom];
      const r = verifierAuCoin(await appeler("/api/robot/position"), xy);
      if (r.erreur) throw new Error(r.erreur);
      mesures[nom] = r.z; afficher(); montrer("");
      const suivant = coinSuivantZ(mesures);
      if (suivant) { ouvrirCoin(suivant); return; }
      // le pavé reste ouvert tant que l'enregistrement n'est pas accepté : la pointe est au contact, il faut pouvoir la remonter
      const calib = await appeler("/api/calibration/zero", { methode: "POST", corps: { z: mesures } });
      jeton++; fermerPave(); etape.replaceChildren(); etape.hidden = true; animation.montrerCoin(null);
      mesures = null; afficher();
      await apres(calib); afficher();
      montrer("Table zero saved. Raise the needle (▲ Up or Go home) before moving the robot.", true);
    } catch (e) { montrer(e.message + (mesures && !coinSuivantZ(mesures) ? " Press Redo next to that corner." : "")); }
  }

  // Mesure abandonnée : l'ancien zéro revient (il protège de nouveau le plateau en Manuel), avec un avertissement.
  const restaurer = () => appeler("/api/calibration/zero/restaurer", { methode: "POST" });
  async function annuler() {
    jeton++; fermerPave(); etape.replaceChildren(); etape.hidden = true; animation.montrerCoin(null);
    mesures = null; afficher();
    try {
      await restaurer(); await apres(null); afficher();
      montrer("Measurement cancelled: the previous table zero is back. If you changed the needle, measure it before running.");
    } catch (e) { montrer("Measurement cancelled: " + e.message); }
  }

  bDebut.addEventListener("click", async () => {
    montrer("");
    try {
      await appeler("/api/calibration/zero", { methode: "DELETE" });     // sinon l'ancien zéro bloquerait la descente (plancher)
      mesures = {}; afficher();
      await apres(null);
      ouvrirCoin(NOMS_COINS[0]);
    } catch (e) { montrer(e.message); }
  });
  afficher();
  // page quittée en pleine mesure : l'ancien zéro revient aussi (sans attendre la réponse)
  return { afficher, demonter: () => { jeton++; fermerPave(); if (mesures) { mesures = null; restaurer().catch(() => {}); } } };
}

export function monter(conteneur, { appeler, store }) {
  const carte = el("div", "carte pad24");
  carte.append(el("h3", "", "Calibration"));
  const etat = el("div", "alerte warn"); etat.style.marginBottom = "12px";
  const aide = el("p", "", "At each of the three corners, lower the needle until it touches the table: X, Y and Z are recorded. " +
    "Z sets the table zero, so you can then set heights in mm. Only needed the first time or if the table has moved.");
  aide.className = "consigne-zero";
  const scene = el("div", "animation-zero"); scene.setAttribute("aria-label", "Animation: the needle touches the table at each corner");
  const coins = {};
  const valeurs = {};                       // nom du coin -> span de sa valeur
  let ouverte = null;                       // { nom, pave, zone } : étape en cours (une seule à la fois)

  const fermerEtape = () => { if (ouverte) { ouverte.pave.demonter(); ouverte.zone.remove(); ouverte = null; animation.montrerCoin(null); } };
  const lignes = NOMS_COINS.map((nom) => {
    const ligne = el("div", "champ");
    const valeur = el("span", "mono hint", "not recorded");
    const b = el("button", "btn sm", LIBELLES[nom]); b.type = "button";
    const zone = el("div", "etape-coin"); zone.style.cssText = "grid-column:1/-1;margin:8px 0 12px";
    b.addEventListener("click", () => {
      const etaitOuverte = ouverte && ouverte.nom === nom;
      fermerEtape();
      if (etaitOuverte) return;
      montrer("");
      const consigne = el("p", "hint", consigneCoin(nom));
      const enregistrer = el("button", "btn sm pri", "Record corner"); enregistrer.type = "button";
      const annuler = el("button", "btn sm", "Cancel"); annuler.type = "button";
      const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
      actions.append(enregistrer, annuler);
      zone.replaceChildren(consigne);
      const pave = monterPave(zone, { store });
      zone.append(actions);
      ligne.after(zone);
      ouverte = { nom, pave, zone };
      animation.montrerCoin(nom);
      annuler.addEventListener("click", fermerEtape);
      enregistrer.addEventListener("click", async () => {
        try {
          const p = await appeler("/api/robot/position");          // position fraîche : le Z du coin fait le zéro du plateau
          const r = positionCoin(p);
          if (r.erreur) throw new Error(r.erreur);
          coins[nom] = r.xyz;
          valeur.textContent = texteCoin(r.xyz); valeur.className = "mono";
          fermerEtape(); maj(); montrer("");
        } catch (e) { montrer(e.message); }
      });
    });
    ligne.append(b, valeur);
    valeurs[nom] = valeur;
    return ligne;
  });
  const btnAppliquer = el("button", "btn sm pri", "Apply calibration"); btnAppliquer.type = "button"; btnAppliquer.disabled = true;
  const btnSupprimer = el("button", "btn sm", "Delete"); btnSupprimer.type = "button";
  const actions = el("div", ""); actions.style.cssText = "display:flex;gap:8px;margin-top:8px";
  actions.append(btnAppliquer, btnSupprimer);
  const msg = el("div", "alerte"); msg.style.cssText = "display:none;margin-top:12px";
  // Section « Needle height » (zéro seul) quand les coins sont enregistrés ; la section des coins se replie alors (plateau déplacé).
  // Plateau = toute la course du robot : les coins sont fixes, un clic suffit (une fois pour toutes), puis on mesure Z.
  const sectionCourse = el("div", "");
  const bCourse = el("button", "btn sm pri", "Use the full robot travel as the table"); bCourse.type = "button";
  bCourse.title = "Corners at the ends of the robot travel: rear-left X 0 Y 0, rear-right X 0 Y max, front-left X max Y 0. Nothing moves.";
  const aideCourse = el("p", "hint", "The table covers the whole robot travel: its corners are fixed, set them once with this button " +
    "(nothing moves), then measure the needle height below.");
  sectionCourse.append(el("h4", "", "Table corners"), aideCourse, bCourse);
  const sectionZ = el("div", ""); sectionZ.hidden = true;
  sectionZ.append(el("h4", "", "Needle height (table zero)"));
  const coinsReplies = el("details", "");
  const titreCoins = el("summary", "", "Table moved? Record the three corners again (X, Y and Z)");
  const corpsCoins = el("div", "");
  coinsReplies.append(titreCoins, corpsCoins);
  corpsCoins.append(aide, ...lignes, actions);
  carte.append(etat, scene, sectionCourse, sectionZ, coinsReplies, msg);
  conteneur.replaceChildren(carte);
  let calibEnregistree = null;
  const disposer = (c) => {
    calibEnregistree = c;
    const zSeul = peutMesurerZSeul(c);
    sectionZ.hidden = !zSeul;
    sectionCourse.hidden = zSeul;                   // déjà calibré : le bouton passe dans la section repliée
    if (zSeul) corpsCoins.prepend(bCourseBis); else bCourseBis.remove();
    titreCoins.textContent = zSeul ? "Table moved? Set the corners again" : "Or record the three corners by hand (X, Y and Z)";
  };

  const maj = () => { btnAppliquer.disabled = !coinsComplets(coins); };
  // Un refus doit se voir (2026-12-08 : « Apply » refusé sans que l'opérateur le voie, calibration perdue au rechargement).
  const montrer = (texte, ok = false) => {
    msg.textContent = texte || ""; msg.className = "alerte " + (ok ? "ok" : "err"); msg.style.display = texte ? "" : "none";
    if (texte && msg.scrollIntoView) msg.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const afficherEtat = (c, inclinaison) => { const r = resumeCalibration(c, inclinaison); etat.textContent = r.texte; etat.className = "alerte " + r.niveau; };
  const relire = () => appeler("/api/calibration").then((r) => { afficherEtat(r.calibration, r.inclinaison_mm); disposer(r.calibration); return r; });
  // Coins déjà enregistrés (config.json, gardés après un redémarrage) : affichés et repris, un seul coin peut être refait.
  const afficherEnregistres = (c) => {
    const enr = coinsEnregistres(c);
    for (const n of NOMS_COINS) {
      if (enr[n]) { coins[n] = [...enr[n]]; valeurs[n].textContent = texteCoin(enr[n]); valeurs[n].className = "mono"; }
    }
    maj();
  };

  relire().then((r) => afficherEnregistres(r.calibration)).catch((e) => montrer(e.message));
  const bCourseBis = el("button", "btn sm", "Use the full robot travel as the table"); bCourseBis.type = "button"; bCourseBis.title = bCourse.title;
  bCourseBis.style.marginBottom = "8px";
  const appliquerCourse = async () => {
    try {
      await appeler("/api/calibration/course", { methode: "POST" });
      coinsReplies.open = false;
      const r = await relire(); afficherEnregistres(r.calibration); mesureZ.afficher();
      montrer("Table corners set to the robot travel. Now measure the needle height (Measure the needle height).", true);
    } catch (e) { montrer(e.message); }
  };
  bCourse.addEventListener("click", appliquerCourse); bCourseBis.addEventListener("click", appliquerCourse);
  btnAppliquer.addEventListener("click", async () => {
    try { await appeler("/api/calibration", { methode: "POST", corps: { coins } }); await relire(); montrer("Calibration and table zero saved.", true); }
    catch (e) { montrer(e.message); }
  });
  btnSupprimer.addEventListener("click", async () => {
    if (!confirm("Delete the saved calibration? Paths will go back to the old frame (X/Y mirrors).")) return;
    try { await appeler("/api/calibration", { methode: "DELETE" }); afficherEtat(null); disposer(null); montrer("Calibration deleted.", true);
      for (const n of NOMS_COINS) { delete coins[n]; valeurs[n].textContent = "not recorded"; valeurs[n].className = "mono hint"; }
      maj(); }
    catch (e) { montrer(e.message); }
  });
  let dims = { largeur: 300, profondeur: 300 };
  appeler("/api/calibration").then((r) => { if (r.calibration) dims = { largeur: r.calibration.largeur_mm, profondeur: r.calibration.profondeur_mm }; }).catch(() => {});
  const animation = monterAnimationZero(scene, { appeler, getDimensions: () => dims });
  const mesureZ = monterMesureZ(sectionZ, { appeler, store, animation, getCalib: () => calibEnregistree, montrer,
    apres: () => relire().then((r) => afficherEnregistres(r.calibration)) });
  relire().then(() => mesureZ.afficher()).catch(() => {});
  return () => { fermerEtape(); mesureZ.demonter(); animation.demonter(); };
}
