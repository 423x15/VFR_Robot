// Panneau de droite de l'Atelier : liste d'éléments, propriétés de l'élément sélectionné, recette.
// Les valeurs saisies passent par les bornes du magasin (projet.js) ; un champ en cours d'édition n'est jamais réécrit.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { indexDepuisY, reglagesEffectifs, longueurChemin } from "./modele.js";
import { monterGraphe } from "./graphe.js";
import { PROFILS, profilParDefaut, profilPersoDepuis } from "./profils.js";

const NOMS_PROFILS = { constant: "Constant", rampe: "Ramp", sinus: "Sine", perso: "Custom" };

export function monterPanneau(racine, { projet, onNoeud = () => {}, lireZRobot = null }) {
  const blocListe = el("div", "bloc"), blocElement = el("div", "bloc"), blocRecette = el("div", "bloc");
  blocRecette.style.borderBottom = "0";
  racine.replaceChildren(blocListe, blocElement, blocRecette);

  let signatureListe = null, cleElement = null, actualisations = [], cleRecette = false, actualisationsRecette = [];

  // Ligne « libellé + champ + unité » ; `lire()` donne la valeur affichée, `ecrire(v)` la commet (change = Entrée ou sortie du champ).
  function champ(libelle, { lire, ecrire, unite, pas = "0.1", texte = false, heritage = null, robotZ = false }) {
    const ligne = el("div", "champ"), label = el("label", "", libelle);
    const saisie = el("input", "val"); saisie.type = texte ? "text" : "number";
    if (!texte) saisie.step = pas;
    const droite = el("div"); droite.style.cssText = "display:flex;align-items:center";
    droite.append(saisie); if (unite) droite.append(el("span", "unite", unite));
    let erreurZ = null;
    if (robotZ && lireZRobot) {                                          // « Use robot Z » : reprend le Z de la pointe du robot
      const b = el("button", "btn sm robot-z", "Robot Z"); b.type = "button"; b.title = "Use robot Z: read the height of the robot's tip";
      erreurZ = el("div", "hint err"); erreurZ.hidden = true;
      b.addEventListener("click", async () => {
        try { erreurZ.hidden = true; saisie.value = await lireZRobot(); saisie.dispatchEvent(new Event("change")); }
        catch (e) { erreurZ.textContent = e.message || String(e); erreurZ.hidden = false; }
      });
      droite.append(b);
    }
    ligne.append(label, droite);
    const pastille = el("span", "heritage", "recipe"); label.append(pastille);
    const lien = el("button", "lien", "Back to recipe"); lien.type = "button"; lien.hidden = true;
    saisie.addEventListener("change", () => ecrire(texte ? saisie.value : Number(saisie.value)));
    lien.addEventListener("click", () => heritage.revenir());
    const actualiser = () => {
      if (document.activeElement !== saisie) saisie.value = lire();
      const herite = heritage ? heritage.herite() : false;
      pastille.hidden = !herite; lien.hidden = !heritage || herite;
    };
    actualiser();
    const noeud = el("div"); noeud.append(ligne); if (erreurZ) noeud.append(erreurZ); if (heritage) noeud.append(lien);
    return { noeud, actualiser };
  }

  function boutons(...defs) {
    const rang = el("div"); rang.style.cssText = "display:flex;gap:8px;margin-top:12px;flex-wrap:wrap";
    for (const [libelle, action] of defs) { const b = el("button", "btn sm", libelle); b.type = "button"; b.addEventListener("click", action); rang.append(b); }
    return rang;
  }

  // ---------------------------------------------------------------- liste
  function rendreListe() {
    const { selection } = projet.etat();
    const resumes = projet.resumes();
    // Le sondage d'état rappelle rendre() chaque seconde : ne pas reconstruire une liste identique (un glisser en cours serait perdu).
    const signature = JSON.stringify([selection, resumes]);
    if (signature === signatureListe) return;
    signatureListe = signature;
    blocListe.replaceChildren(el("h4", "", `Elements · ${resumes.length}`));
    if (!resumes.length) {
      blocListe.append(el("p", "hint", "No element. Pick a drawing tool and draw on the table."));
      return;
    }
    const liste = el("div", "liste");
    for (const r of resumes) {
      const ligne = el("div", r.id === selection ? "el on" : "el"); ligne.dataset.id = r.id;
      const num = el("span", "num", String(r.numero)); num.title = "Drag to reorder";
      const texte = el("div", "", r.titre); texte.append(el("small", "", r.detail));
      ligne.append(num, texte, el("span", "hint mono", `${decimale(r.duree_s, 1)} s`));
      ligne.addEventListener("click", () => projet.selectionner(r.id));
      glisser(num, ligne, r.id, liste);
      liste.append(ligne);
    }
    blocListe.append(liste, el("p", "hint", "Run order = drawing order. Drag the number to reorder."));
    blocListe.lastChild.style.marginTop = "8px";
  }

  function glisser(poignee, ligne, id, liste) {
    let actif = false;
    const cibleIndex = (y) => {
      const autres = [...liste.children].filter((c) => c !== ligne);
      return indexDepuisY(y, autres.map((c) => { const b = c.getBoundingClientRect(); return b.top + b.height / 2; }));
    };
    poignee.addEventListener("pointerdown", (e) => {
      e.preventDefault(); e.stopPropagation(); actif = true; ligne.classList.add("glisse");
      try { poignee.setPointerCapture(e.pointerId); } catch (_) { /* déjà relâché */ }
    });
    poignee.addEventListener("pointerup", (e) => {
      if (!actif) return;
      actif = false; ligne.classList.remove("glisse");
      const i = cibleIndex(e.clientY);
      if (i !== projet.etat().elements.findIndex((x) => x.id === id)) projet.reordonner(id, i);
    });
    poignee.addEventListener("pointercancel", () => { actif = false; ligne.classList.remove("glisse"); });
    poignee.addEventListener("click", (e) => e.stopPropagation());
  }

  // ---------------------------------------------------------------- élément sélectionné
  function rendreElement(force) {
    const { elements, selection, recette } = projet.etat();
    const e = elements.find((x) => x.id === selection);
    // Une courbe se reconstruit quand ses points clés changent de nombre, de type ou de fermeture (pas pendant la saisie d'un rayon).
    const formeCourbe = e && e.forme === "courbe" ? `${e.params.ferme}:${e.params.points_cles.map((k) => k.type[0]).join("")}` : "";
    const cle = e ? [e.id, e.type, e.profil ? e.profil.type : (e.type === "cordon" ? "constant" : "-"), elements.indexOf(e), elements.length, formeCourbe].join("|") : "";
    if (!force && cle === cleElement) { actualisations.forEach((f) => f()); return; }
    cleElement = cle; actualisations = [];
    if (!e) { blocElement.hidden = true; return; }
    blocElement.hidden = false;
    const numero = elements.indexOf(e) + 1;
    blocElement.replaceChildren(el("h4", "", `Element ${numero} · ${e.type === "point" ? "Dot" : "Bead"}`));
    const ajouter = (c) => { blocElement.append(c.noeud); actualisations.push(c.actualiser); };
    const maj = (patch) => projet.modifierElement(e.id, patch);
    const courant = () => projet.etat().elements.find((x) => x.id === e.id);
    const eff = () => reglagesEffectifs(courant(), projet.etat().recette);
    const heritable = (cle) => ({ herite: () => courant()[cle] === null, revenir: () => maj({ [cle]: null }) });

    if (e.type === "point") {
      ajouter(champ("Duration", { unite: "s", pas: "0.1", lire: () => eff().duree_s, ecrire: (v) => maj({ duree_s: v }), heritage: heritable("duree_s") }));
      ajouter(champ("Flow", { unite: "V", lire: () => eff().debit_v, ecrire: (v) => maj({ debit_v: v }), heritage: heritable("debit_v") }));
      ajouter(champ("Dispense Z", { unite: "mm", lire: () => eff().z_depot_mm, ecrire: (v) => maj({ z_depot_mm: v }), heritage: heritable("z_depot_mm"), robotZ: true }));
    } else {
      if (e.forme === "courbe") rendreCourbe(e, ajouter, courant);
      if (e.forme === "sinusoide") {
        const regler = (patch) => projet.reglerSinusoide(e.id, patch);
        ajouter(champ("Amplitude", { unite: "mm", pas: "1", lire: () => Math.round(courant().params.amplitude * 10) / 10, ecrire: (v) => regler({ amplitude: v }) }));
        ajouter(champ("Periods", { pas: "1", lire: () => courant().params.periodes, ecrire: (v) => regler({ periodes: v }) }));
        blocElement.append(el("p", "hint", "Defaults: amplitude = length / 10, 4 periods."));
      }
      blocElement.append(Object.assign(el("div", "hint", "Flow"), { style: "margin-bottom:6px" }));
      const type = e.profil ? e.profil.type : "constant";
      const seg = el("div", "seg");
      for (const p of PROFILS) {
        const b = el("button", p === type ? "on" : "", NOMS_PROFILS[p]); b.type = "button";
        b.addEventListener("click", () => {
          if (p === type) return;
          const L = longueurChemin(courant().chemin);
          maj({ profil: p === "perso" ? profilPersoDepuis(profil(), L, eff().debit_v) : profilParDefaut(p, eff().debit_v) });
        });
        seg.append(b);
      }
      if (type === "peinture") { const b = el("button", "on", "Painted"); b.type = "button"; b.disabled = true; seg.append(b); }
      blocElement.append(seg);
      const profil = () => courant().profil;
      const zoneGraphe = el("div", "graphe-zone"); blocElement.append(zoneGraphe);
      const graphe = monterGraphe(zoneGraphe, {
        lire: () => ({ profil: profil(), longueurMm: longueurChemin(courant().chemin), debitHerite: eff().debit_v }),
        ecrire: (nouveau) => maj({ profil: nouveau }),
        onChoix: onNoeud,
      });
      actualisations.push(graphe.rendre);
      const majProfil = (cle, v) => maj({ profil: { ...(profil() || { type: "constant" }), [cle]: v } });
      if (type === "constant") {
        ajouter(champ("Flow", { unite: "V", lire: () => (profil() ? profil().debit_v : eff().debit_v), ecrire: (v) => maj({ profil: { type: "constant", debit_v: v } }),
          heritage: { herite: () => !profil(), revenir: () => maj({ profil: null }) } }));
      } else if (type === "rampe") {
        ajouter(champ("Start", { unite: "V", lire: () => profil().debut_v, ecrire: (v) => majProfil("debut_v", v) }));
        ajouter(champ("End", { unite: "V", lire: () => profil().fin_v, ecrire: (v) => majProfil("fin_v", v) }));
      } else if (type === "sinus") {
        ajouter(champ("Minimum", { unite: "V", lire: () => profil().min_v, ecrire: (v) => majProfil("min_v", v) }));
        ajouter(champ("Maximum", { unite: "V", lire: () => profil().max_v, ecrire: (v) => majProfil("max_v", v) }));
        ajouter(champ("Period", { unite: "mm", pas: "1", lire: () => profil().periode_mm, ecrire: (v) => majProfil("periode_mm", v) }));
      }
      ajouter(champ("Speed", { unite: "mm/s", pas: "1", lire: () => eff().vitesse_mm_s, ecrire: (v) => maj({ vitesse_mm_s: v }), heritage: heritable("vitesse_mm_s") }));
      ajouter(champ("Dispense Z", { unite: "mm", lire: () => eff().z_depot_mm, ecrire: (v) => maj({ z_depot_mm: v }), heritage: heritable("z_depot_mm"), robotZ: true }));
    }
    blocElement.append(boutons(
      ["Move up", () => projet.monter(e.id)], ["Move down", () => projet.descendre(e.id)], ["Delete", () => projet.supprimer(e.id)]));
  }

  // Courbe : ouverte / fermée et liste des points clés (type, rayon du coin, insertion, suppression).
  function rendreCourbe(e, ajouter, courant) {
    const ferme = courant().params.ferme, nb = courant().params.points_cles.length;
    const seg = el("div", "seg");
    for (const [nom, valeur] of [["Open", false], ["Closed", true]]) {
      const b = el("button", ferme === valeur ? "on" : "", nom); b.type = "button";
      b.disabled = valeur && nb < 3 && !ferme;
      b.addEventListener("click", () => { if (ferme !== valeur) projet.fermerCourbe(e.id, valeur); });
      seg.append(b);
    }
    blocElement.append(seg, el("div", "hint", "Key points"));
    courant().params.points_cles.forEach((k, i) => {
      const ligne = el("div", "point-cle");
      ligne.append(el("span", "num", String(i + 1)));
      const type = el("div", "seg");
      for (const [nom, valeur] of [["Smooth", "lisse"], ["Corner", "coin"]]) {
        const b = el("button", k.type === valeur ? "on" : "", nom); b.type = "button";
        b.addEventListener("click", () => { if (courant().params.points_cles[i].type !== valeur) projet.reglerPointCle(e.id, i, { type: valeur }); });
        type.append(b);
      }
      ligne.append(type);
      if (k.type === "coin") {
        ajouter(champ("Radius", { unite: "mm", pas: "0.5", lire: () => courant().params.points_cles[i].rayon_mm, ecrire: (v) => projet.reglerPointCle(e.id, i, { rayon_mm: v }) }));
        blocElement.lastChild.classList.add("rayon-point-cle");
      }
      const apres = el("button", "btn sm", "Add point after"); apres.type = "button";
      apres.disabled = !ferme && i === nb - 1;
      apres.addEventListener("click", () => projet.insererPointCle(e.id, i));
      const supprimer = el("button", "btn sm", "Delete"); supprimer.type = "button"; supprimer.disabled = nb <= 2;
      supprimer.addEventListener("click", () => projet.supprimerPointCle(e.id, i));
      const actions = el("div", "actions-point-cle"); actions.append(apres, supprimer);
      blocElement.insertBefore(ligne, blocElement.lastChild && k.type === "coin" ? blocElement.lastChild : null);
      blocElement.append(actions);
    });
  }

  // ---------------------------------------------------------------- recette
  function rendreRecette() {
    if (!cleRecette) {
      cleRecette = true;
      blocRecette.replaceChildren(el("h4", "", "Recipe"));
      const maj = (patch) => projet.modifierRecette(patch);
      const r = () => projet.etat().recette;
      const ajouter = (c) => { blocRecette.append(c.noeud); actualisationsRecette.push(c.actualiser); };
      ajouter(champ("Material", { texte: true, lire: () => r().materiau, ecrire: (v) => maj({ materiau: v }) }));
      ajouter(champ("Travel Z", { unite: "mm", lire: () => r().z_deplacement_mm, ecrire: (v) => maj({ z_deplacement_mm: v }), robotZ: true }));
      ajouter(champ("Dispense Z", { unite: "mm", lire: () => r().z_depot_mm, ecrire: (v) => maj({ z_depot_mm: v }), robotZ: true }));
      ajouter(champ("Speed", { unite: "mm/s", pas: "1", lire: () => r().vitesse_mm_s, ecrire: (v) => maj({ vitesse_mm_s: v }) }));
      ajouter(champ("Flow", { unite: "V", lire: () => r().debit_v, ecrire: (v) => maj({ debit_v: v }) }));
      ajouter(champ("Dot duration", { unite: "s", pas: "0.1", lire: () => r().duree_point_s, ecrire: (v) => maj({ duree_point_s: v }) }));
      ajouter(champ("Dispense lead time", { unite: "s", pas: "0.05", lire: () => r().pre_dosage_s, ecrire: (v) => maj({ pre_dosage_s: v }) }));
      blocRecette.append(Object.assign(el("div", "alerte warn"), { hidden: true, id: "alerte-z" }));
      blocRecette.append(el("p", "hint", "“Recipe” values apply to every element without its own setting. Dispense lead time: how long the dispenser runs before the robot starts a bead (0 = together); lower it if the product comes out too early."));
    }
    actualisationsRecette.forEach((f) => f());
    const { z_depot_mm: zd, z_deplacement_mm: zp } = projet.etat().recette;
    const alerte = blocRecette.querySelector("#alerte-z");
    alerte.hidden = zp < zd;
    alerte.textContent = "Z+ lowers the tip: the travel Z must be smaller than the dispense Z.";
  }

  function rendre() { rendreListe(); rendreElement(false); rendreRecette(); }
  rendre();
  return { rendre };
}
