// Magasin du projet de dessin de l'Atelier : éléments, sélection, recette. Singleton de module (survit au changement
// de page, perdu au rechargement : l'enregistrement durable est le plan Recettes).
import { creerElementPoint, creerElementCordon, resumeElement, dureeElement, dureeTotale, longueurChemin } from "./modele.js";
import { borner } from "../manuel/debit.js";
import { restaurer } from "./memoire.js";
import { normaliserProfil, borneVitesse, borneDuree, borneZ, borneLatence } from "./profils.js";

const pointsDe = (e) => (e.type === "point" ? [[e.x, e.y]] : e.chemin);
const borne = (v, a, b) => Math.min(b, Math.max(a, v));

// Valeur d'un champ d'élément : null = hérité de la recette, sinon passée par la borne du champ.
const BORNES_ELEMENT = {
  debit_v: (v) => borner(v), vitesse_mm_s: borneVitesse, z_depot_mm: borneZ, duree_s: borneDuree,
  profil: (v) => normaliserProfil(v),
};
const BORNES_RECETTE = {
  debit_v: (v) => borner(v), vitesse_mm_s: borneVitesse, z_depot_mm: borneZ, z_deplacement_mm: borneZ,
  duree_point_s: borneDuree, pre_dosage_s: borneLatence, materiau: String, nom: String,
};

function appliquer(table, patch, base) {
  const sortie = { ...base };
  for (const [cle, valeur] of Object.entries(patch)) {
    if (!(cle in table)) continue;
    sortie[cle] = valeur === null && table === BORNES_ELEMENT ? null : table[cle](valeur);
  }
  return sortie;
}

export function creerProjet(recette) {
  let etat = { recette: { ...recette }, elements: [], selection: null };
  let compteur = 0;
  let source = null;                     // recette enregistrée dont vient le projet : {id, instantane}
  let abonnes = [];
  const changer = (suite) => { etat = { ...etat, ...suite }; for (const fn of abonnes) fn(etat); };
  const indexDe = (id) => etat.elements.findIndex((e) => e.id === id);
  const remplacer = (id, fn) => changer({ elements: etat.elements.map((e) => (e.id === id ? fn(e) : e)) });

  const projet = {
    etat: () => etat,
    abonner(fn) { abonnes.push(fn); return () => { abonnes = abonnes.filter((x) => x !== fn); }; },

    ajouter(brouillons) {
      const crees = brouillons.map((b) => {
        const id = `e${++compteur}`;
        return b.type === "point" ? creerElementPoint({ id, x: b.x, y: b.y })
          : creerElementCordon({ id, forme: b.forme, chemin: b.chemin.map((p) => [...p]), params: b.params });
      });
      changer({ elements: [...etat.elements, ...crees], selection: crees.length ? crees[crees.length - 1].id : etat.selection });
      return crees.map((e) => e.id);
    },
    supprimer(id) {
      changer({ elements: etat.elements.filter((e) => e.id !== id), selection: etat.selection === id ? null : etat.selection });
    },
    // ---- Recettes : le projet vient d'une recette enregistrée (ou non) et sait s'il a été modifié depuis.
    instantane: () => JSON.stringify({ recette: etat.recette, elements: etat.elements }),
    source: () => source,
    modifie: () => (source ? projet.instantane() !== source.instantane : etat.elements.length > 0),
    // `instantane` : le dessin tel qu'il a été ENVOYÉ (une retouche faite pendant l'envoi reste « modifiée »).
    marquerEnregistre(id, version = null, instantane = null) { source = { id, version, instantane: instantane ?? projet.instantane() }; for (const fn of abonnes) fn(etat); },
    charger({ id = null, version = null, recette, elements, instantane = null }) {
      const copie = structuredClone({ recette, elements });
      const num = copie.elements.map((e) => Number(/^e(\d+)$/.exec(e.id || "")?.[1] || 0));
      compteur = Math.max(0, ...num);
      source = id ? { id, version, instantane: instantane ?? JSON.stringify(copie) } : null;
      changer({ recette: copie.recette, elements: copie.elements, selection: null });
    },
    nouveau(recette) { compteur = 0; source = null; changer({ recette: { ...recette }, elements: [], selection: null }); },

    selectionner(id) { if (id !== etat.selection) changer({ selection: id }); },

    reordonner(id, nouvelIndex) {
      const i = indexDe(id);
      if (i < 0) return;
      const liste = [...etat.elements];
      const [e] = liste.splice(i, 1);
      liste.splice(borne(nouvelIndex, 0, liste.length), 0, e);
      changer({ elements: liste });
    },
    monter(id) { projet.reordonner(id, indexDe(id) - 1); },
    descendre(id) { projet.reordonner(id, indexDe(id) + 1); },

    deplacer(id, du, dv, plateau) {
      const e = etat.elements[indexDe(id)];
      if (!e) return;
      const pts = pointsDe(e);
      const us = pts.map((p) => p[0]), vs = pts.map((p) => p[1]);
      const dx = borne(du, -Math.min(...us), plateau.largeur - Math.max(...us));
      const dy = borne(dv, -Math.min(...vs), plateau.profondeur - Math.max(...vs));
      remplacer(id, (el) => (el.type === "point" ? { ...el, x: el.x + dx, y: el.y + dy }
        : { ...el, chemin: el.chemin.map(([u, v]) => [u + dx, v + dy]) }));
    },
    deplacerPoignee(id, index, u, v, plateau) {
      remplacer(id, (el) => {
        if (el.type !== "cordon" || el.forme !== "ligne" || !el.chemin[index]) return el;
        const chemin = el.chemin.map((p, i) => (i === index ? [borne(u, 0, plateau.largeur), borne(v, 0, plateau.profondeur)] : p));
        return { ...el, chemin, params: { ...el.params, longueur: longueurChemin(chemin) } };
      });
    },

    modifierElement(id, patch) { remplacer(id, (el) => appliquer(BORNES_ELEMENT, patch, el)); },
    modifierRecette(patch) { changer({ recette: appliquer(BORNES_RECETTE, patch, etat.recette) }); },

    resumes() {
      return etat.elements.map((e, i) => {
        const resume = resumeElement(e, etat.recette);
        return {
          id: e.id, numero: i + 1, type: e.type, titre: e.type === "point" ? "Dot" : "Bead",
          detail: e.type === "point" ? resume.replace(/^Dot · /, "") : resume,
          duree_s: dureeElement(e, etat.recette),
        };
      });
    },
    totaux: () => ({ nb: etat.elements.length, duree_s: dureeTotale(etat.elements, etat.recette) }),
  };
  return projet;
}

let courant = null;
export function projetCourant(recette) {
  if (!courant) {
    courant = creerProjet(recette);
    courant.restaure = restaurer(courant);       // rechargement de la page : le projet revient de la mémoire locale
  }
  return courant;
}
export const projetExiste = () => courant !== null;
export function oublierProjetCourant() { courant = null; }
