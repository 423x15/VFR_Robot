// Panneau de droite de l'Atelier : liste d'éléments, propriétés de l'élément sélectionné, recette.
// Les valeurs saisies passent par les bornes du magasin (projet.js) ; un champ en cours d'édition n'est jamais réécrit.
import { el } from "../../dom.js";
import { decimale } from "../../format.js";
import { indexDepuisY, reglagesEffectifs } from "./modele.js";
import { PROFILS, profilParDefaut } from "./profils.js";

const NOMS_PROFILS = { constant: "Constant", rampe: "Rampe", sinus: "Sinus", perso: "Perso" };

export function monterPanneau(racine, { projet }) {
  const blocListe = el("div", "bloc"), blocElement = el("div", "bloc"), blocRecette = el("div", "bloc");
  blocRecette.style.borderBottom = "0";
  racine.replaceChildren(blocListe, blocElement, blocRecette);

  let signatureListe = null, cleElement = null, actualisations = [], cleRecette = false, actualisationsRecette = [];

  // Ligne « libellé + champ + unité » ; `lire()` donne la valeur affichée, `ecrire(v)` la commet (change = Entrée ou sortie du champ).
  function champ(libelle, { lire, ecrire, unite, pas = "0.1", texte = false, heritage = null }) {
    const ligne = el("div", "champ"), label = el("label", "", libelle);
    const saisie = el("input", "val"); saisie.type = texte ? "text" : "number";
    if (!texte) saisie.step = pas;
    const droite = el("div"); droite.style.cssText = "display:flex;align-items:center";
    droite.append(saisie); if (unite) droite.append(el("span", "unite", unite));
    ligne.append(label, droite);
    const pastille = el("span", "heritage", "recette"); label.append(pastille);
    const lien = el("button", "lien", "Revenir à la recette"); lien.type = "button"; lien.hidden = true;
    saisie.addEventListener("change", () => ecrire(texte ? saisie.value : Number(saisie.value)));
    lien.addEventListener("click", () => heritage.revenir());
    const actualiser = () => {
      if (document.activeElement !== saisie) saisie.value = lire();
      const herite = heritage ? heritage.herite() : false;
      pastille.hidden = !herite; lien.hidden = !heritage || herite;
    };
    actualiser();
    const noeud = el("div"); noeud.append(ligne); if (heritage) noeud.append(lien);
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
    blocListe.replaceChildren(el("h4", "", `Éléments · ${resumes.length}`));
    if (!resumes.length) {
      blocListe.append(el("p", "hint", "Aucun élément. Choisir un outil de tracé et dessiner sur le plateau."));
      return;
    }
    const liste = el("div", "liste");
    for (const r of resumes) {
      const ligne = el("div", r.id === selection ? "el on" : "el"); ligne.dataset.id = r.id;
      const num = el("span", "num", String(r.numero)); num.title = "Glisser pour réordonner";
      const texte = el("div", "", r.titre); texte.append(el("small", "", r.detail));
      ligne.append(num, texte, el("span", "hint mono", `${decimale(r.duree_s, 1)} s`));
      ligne.addEventListener("click", () => projet.selectionner(r.id));
      glisser(num, ligne, r.id, liste);
      liste.append(ligne);
    }
    blocListe.append(liste, el("p", "hint", "Ordre d'exécution = ordre de dessin. Glisser le numéro pour réordonner."));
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
    const cle = e ? [e.id, e.type, e.profil ? e.profil.type : "-", e.profil && e.profil.noeuds ? e.profil.noeuds.length : 0, elements.indexOf(e), elements.length].join("|") : "";
    if (!force && cle === cleElement) { actualisations.forEach((f) => f()); return; }
    cleElement = cle; actualisations = [];
    if (!e) { blocElement.hidden = true; return; }
    blocElement.hidden = false;
    const numero = elements.indexOf(e) + 1;
    blocElement.replaceChildren(el("h4", "", `Élément ${numero} · ${e.type === "point" ? "Point" : "Cordon"}`));
    const ajouter = (c) => { blocElement.append(c.noeud); actualisations.push(c.actualiser); };
    const maj = (patch) => projet.modifierElement(e.id, patch);
    const courant = () => projet.etat().elements.find((x) => x.id === e.id);
    const eff = () => reglagesEffectifs(courant(), projet.etat().recette);
    const heritable = (cle) => ({ herite: () => courant()[cle] === null, revenir: () => maj({ [cle]: null }) });

    if (e.type === "point") {
      ajouter(champ("Durée", { unite: "s", pas: "0.05", lire: () => eff().duree_s, ecrire: (v) => maj({ duree_s: v }), heritage: heritable("duree_s") }));
      ajouter(champ("Débit", { unite: "V", lire: () => eff().debit_v, ecrire: (v) => maj({ debit_v: v }), heritage: heritable("debit_v") }));
    } else {
      blocElement.append(Object.assign(el("div", "hint", "Débit"), { style: "margin-bottom:6px" }));
      const type = e.profil ? e.profil.type : "constant";
      const seg = el("div", "seg");
      for (const p of PROFILS) {
        const b = el("button", p === type ? "on" : "", NOMS_PROFILS[p]); b.type = "button";
        b.addEventListener("click", () => { if (p !== type) maj({ profil: profilParDefaut(p, eff().debit_v) }); });
        seg.append(b);
      }
      blocElement.append(seg);
      const profil = () => courant().profil;
      const majProfil = (cle, v) => maj({ profil: { ...(profil() || { type: "constant" }), [cle]: v } });
      if (type === "constant") {
        ajouter(champ("Débit", { unite: "V", lire: () => (profil() ? profil().debit_v : eff().debit_v), ecrire: (v) => maj({ profil: { type: "constant", debit_v: v } }),
          heritage: { herite: () => !profil(), revenir: () => maj({ profil: null }) } }));
      } else if (type === "rampe") {
        ajouter(champ("Début", { unite: "V", lire: () => profil().debut_v, ecrire: (v) => majProfil("debut_v", v) }));
        ajouter(champ("Fin", { unite: "V", lire: () => profil().fin_v, ecrire: (v) => majProfil("fin_v", v) }));
      } else if (type === "sinus") {
        ajouter(champ("Minimum", { unite: "V", lire: () => profil().min_v, ecrire: (v) => majProfil("min_v", v) }));
        ajouter(champ("Maximum", { unite: "V", lire: () => profil().max_v, ecrire: (v) => majProfil("max_v", v) }));
        ajouter(champ("Période", { unite: "mm", pas: "1", lire: () => profil().periode_mm, ecrire: (v) => majProfil("periode_mm", v) }));
      } else {
        profil().noeuds.forEach((n, i) => {
          const noeuds = () => profil().noeuds.map((x) => [...x]);
          ajouter(champ(`Nœud ${i + 1} · position`, { unite: "%", pas: "1", lire: () => Math.round(profil().noeuds[i][0] * 100),
            ecrire: (v) => { const t = noeuds(); t[i][0] = v / 100; maj({ profil: { type: "perso", noeuds: t } }); } }));
          ajouter(champ(`Nœud ${i + 1} · débit`, { unite: "V", lire: () => profil().noeuds[i][1],
            ecrire: (v) => { const t = noeuds(); t[i][1] = v; maj({ profil: { type: "perso", noeuds: t } }); } }));
        });
        blocElement.append(boutons(
          ["Ajouter un nœud", () => maj({ profil: { type: "perso", noeuds: [...profil().noeuds, [1, eff().debit_v]] } })],
          ["Retirer le dernier", () => { const t = profil().noeuds; if (t.length > 2) maj({ profil: { type: "perso", noeuds: t.slice(0, -1) } }); }]));
      }
      ajouter(champ("Vitesse", { unite: "mm/s", pas: "1", lire: () => eff().vitesse_mm_s, ecrire: (v) => maj({ vitesse_mm_s: v }), heritage: heritable("vitesse_mm_s") }));
      ajouter(champ("Z dépôt", { unite: "mm", lire: () => eff().z_depot_mm, ecrire: (v) => maj({ z_depot_mm: v }), heritage: heritable("z_depot_mm") }));
    }
    blocElement.append(boutons(
      ["Monter", () => projet.monter(e.id)], ["Descendre", () => projet.descendre(e.id)], ["Supprimer", () => projet.supprimer(e.id)]));
  }

  // ---------------------------------------------------------------- recette
  function rendreRecette() {
    if (!cleRecette) {
      cleRecette = true;
      blocRecette.replaceChildren(el("h4", "", "Recette"));
      const maj = (patch) => projet.modifierRecette(patch);
      const r = () => projet.etat().recette;
      const ajouter = (c) => { blocRecette.append(c.noeud); actualisationsRecette.push(c.actualiser); };
      ajouter(champ("Matériau", { texte: true, lire: () => r().materiau, ecrire: (v) => maj({ materiau: v }) }));
      ajouter(champ("Z déplacement", { unite: "mm", lire: () => r().z_deplacement_mm, ecrire: (v) => maj({ z_deplacement_mm: v }) }));
      ajouter(champ("Z dépôt", { unite: "mm", lire: () => r().z_depot_mm, ecrire: (v) => maj({ z_depot_mm: v }) }));
      ajouter(champ("Vitesse", { unite: "mm/s", pas: "1", lire: () => r().vitesse_mm_s, ecrire: (v) => maj({ vitesse_mm_s: v }) }));
      ajouter(champ("Débit", { unite: "V", lire: () => r().debit_v, ecrire: (v) => maj({ debit_v: v }) }));
      ajouter(champ("Durée d'un point", { unite: "s", pas: "0.05", lire: () => r().duree_point_s, ecrire: (v) => maj({ duree_point_s: v }) }));
      blocRecette.append(Object.assign(el("div", "alerte warn"), { hidden: true, id: "alerte-z" }));
      blocRecette.append(el("p", "hint", "Les valeurs « recette » s'appliquent à tout élément sans réglage propre."));
    }
    actualisationsRecette.forEach((f) => f());
    const { z_depot_mm: zd, z_deplacement_mm: zp } = projet.etat().recette;
    const alerte = blocRecette.querySelector("#alerte-z");
    alerte.hidden = zp < zd;
    alerte.textContent = "Z+ fait descendre la pointe : le Z de déplacement doit être plus petit que le Z de dépôt.";
  }

  function rendre() { rendreListe(); rendreElement(false); rendreRecette(); }
  rendre();
  return { rendre };
}
