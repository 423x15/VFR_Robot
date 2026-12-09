import test from "node:test";
import assert from "node:assert/strict";
import { appliquerPose, creerPieceProjet, empreintePiece, pointHautPiece, faceDuTriangle, trace3d, libelleFace, avertissementUnites } from "../js/pages/atelier/piece.js";
import { creerProjet } from "../js/pages/atelier/projet.js";
import { recetteInitiale } from "../js/pages/atelier/modele.js";
import { construireRequete, etatBoutons, signatureProjet } from "../js/pages/atelier/execution.js";
import { corpsApercu, cleApercu, refusAiguille, creerSuiviPiece, etatSauvegarde } from "../js/pages/atelier/relief-plateau.js";
import { sauvegarder, restaurer } from "../js/pages/atelier/memoire.js";
import { peutEntrer } from "../js/pages/atelier/demo.js";
import { appeler } from "../js/api.js";

const plateau = { largeur: 320, profondeur: 300, calibre: true };
const proche = (a, b) => a.forEach((p, i) => p.forEach((x, k) => assert.ok(Math.abs(x - b[i][k]) < 1e-6, `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`)));
export const IMPORT = { id: "0123456789abcdef", nom: "coin.stl" };
export const RELIEF = { hauteur_max: 20, empreinte_locale: [[-30, -20], [30, -20], [30, 20], [-30, 20]], point_haut_local: [30, 0] };
const nouveau = () => { const p = creerProjet(recetteInitiale({ hauteur_depot_mm: 5, hauteur_deplacement_mm: 20 })); p.poserPiece(creerPieceProjet(IMPORT, RELIEF, plateau)); p.ajouter([{ type: "cordon", forme: "ligne", chemin: [[140, 150], [180, 150]], params: {} }]); return p; };
const piece = (p) => p.etat().piece;

test("pose : 90° envoie +u vers l'avant (sens horaire à l'écran)", () => {
  proche(appliquerPose([[10, 0]], { u: 0, v: 10, angle_deg: 90 }), [[0, 20]]);
});

test("la pièce est posée au centre, hauteur à régler, empreinte et point haut suivent la pose", () => {
  const p = nouveau();
  assert.deepEqual(piece(p).pose, { u: 160, v: 150, angle_deg: 0 });
  assert.equal(piece(p).z0, null); assert.equal(piece(p).marge, 5);
  p.reglerPose({ angle_deg: 90 }, plateau);
  proche([pointHautPiece(piece(p))], [[160, 180]]);
  proche(empreintePiece(piece(p)).slice(0, 1), [[180, 120]]);
});

test("déplacer ou pivoter la pièce annule la hauteur ; Ctrl+Z ramène les deux ensemble", () => {
  const p = nouveau(); p.confirmerHauteur(30);
  assert.equal(piece(p).z0, 30);
  const avant = piece(p);
  p.reglerPose({ u: NaN }, plateau); assert.equal(piece(p), avant);
  p.reglerPose({ u: 9999 }, plateau);
  assert.equal(piece(p).pose.u, 320); assert.equal(piece(p).z0, null);
  p.annuler(); assert.equal(piece(p).z0, 30); assert.equal(piece(p).pose.u, 160);
});

test("marge réglable et bornée, sans perdre la hauteur ; retirer la pièce", () => {
  const p = nouveau(); p.confirmerHauteur(30); p.reglerMarge(500);
  assert.equal(piece(p).marge, 50); assert.equal(piece(p).z0, 30);
  p.retirerPiece(); assert.equal(piece(p), null);
  assert.equal(p.etat().elements.length, 1);
});

test("la requête porte la pièce (sans les données d'affichage ni réglage enseigné) ; l'épaisseur est ignorée", () => {
  const p = nouveau(); p.confirmerHauteur(30); p.modifierRecette({ epaisseur_mm: 12 });
  const r = construireRequete(p.etat(), { sansDosage: true });
  assert.deepEqual(r.piece, { id: IMPORT.id, nom: "coin.stl", pose: { u: 160, v: 150, angle_deg: 0 } });
  assert.equal(r.epaisseur_mm, 0); assert.equal(r.hauteur_deplacement_mm, 20);
  p.retirerPiece(); assert.ok(!("piece" in construireRequete(p.etat(), { sansDosage: true })));
});

test("boutons : zéro du plateau manquant bloque tout ; essai requis bloque Run seulement", () => {
  const OK = { robot: { connecte: true, arme: true }, doseur: { connecte: true, defaut: false } };
  const base = { etatServeur: OK, nbElements: 1, zoneDegagee: true, enCours: false, calibre: true };
  const a = etatBoutons({ ...base, zeroManquant: true });
  assert.equal(a.essai.actif, false); assert.equal(a.lancer.raison, "Measure the table zero first (Bench › Calibration)");
  const b = etatBoutons({ ...base, essaiRequis: true });
  assert.equal(b.essai.actif, true); assert.equal(b.lancer.actif, false); assert.equal(b.lancer.raison, "Run a successful dry run first");
});

test("la signature change avec le dessin, la pose et les hauteurs, pas avec la sélection", () => {
  const p = nouveau();
  const s = signatureProjet(p.etat());
  p.selectionner(null); assert.equal(signatureProjet(p.etat()), s);
  p.modifierRecette({ hauteur_mm: 6 }); assert.notEqual(signatureProjet(p.etat()), s);
  p.modifierRecette({ hauteur_mm: 5 }); assert.equal(signatureProjet(p.etat()), s);
  p.modifierRecette({ hauteur_deplacement_mm: 30 }); assert.notEqual(signatureProjet(p.etat()), s);
  p.modifierRecette({ hauteur_deplacement_mm: 20 }); assert.equal(signatureProjet(p.etat()), s);
  p.deplacer("e1", 1, 0, plateau); assert.notEqual(signatureProjet(p.etat()), s);
});

test("mémoire locale : pièce conservée ; un ancien cordon « piece » est ignoré", () => {
  const d = {}, s = { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = v; }, removeItem: (k) => { delete d[k]; } };
  const p = nouveau(); p.confirmerHauteur(30); sauvegarder(p, s);
  const q = creerProjet(recetteInitiale(null)); assert.equal(restaurer(q, s), true);
  assert.deepEqual(piece(q), { ...piece(p), z0: null, verifiee: false }); assert.equal(q.modifie(), true);     // position à revérifier avec le robot
  const brut = JSON.parse(d["vfr.atelier.projet"]);
  brut.elements.push({ id: "e9", type: "cordon", forme: "piece", chemin: [[0, 0], [1, 1]], params: {} }); brut.piece = { id: 3 };
  d["vfr.atelier.projet"] = JSON.stringify(brut);
  const r = creerProjet(recetteInitiale(null)); assert.equal(restaurer(r, s), true);
  assert.equal(r.etat().elements.length, 1); assert.equal(piece(r), null);
});

test("mode démo refusé tant qu'une pièce est posée", () => {
  assert.match(peutEntrer({ enCours: false, aUnePiece: true }).raison, /part/);
});

test("3D : triangle touché → face, et chemin local replacé sur la pièce (sans miroir)", () => {
  const faces = [{ id: 0, triangles: [0, 1] }, { id: 1, triangles: [5] }];
  assert.equal(faceDuTriangle(faces, 5), 1); assert.equal(faceDuTriangle(faces, 3), null);
  assert.deepEqual(trace3d([[-10, -5]], [[0, 0, 0], [80, 50, 20]], 18), [[30, 30, 18]]);
});

test("libellés des faces et avertissement d'unités", () => {
  assert.equal(libelleFace({ nature: "ring", largeur_mm: 3, profondeur_mm: 2, aire_mm2: 640 }), "Ring · 3 mm wide · 2 mm below the top");
  assert.equal(avertissementUnites([80, 50, 20], plateau), null);
  assert.match(avertissementUnites([800, 500, 200], plateau), /millimetres/);
});

test("appeler : un corps brut part tel quel, les erreurs restent lisibles", async () => {
  let vu;
  const ok = async (url, init) => { vu = init; return { ok: true, status: 200, json: async () => ({ id: "x" }) }; };
  const octets = new Uint8Array([1, 2, 3]);
  assert.deepEqual(await appeler("/api/piece", { methode: "POST", brut: octets }, ok), { id: "x" });
  assert.equal(vu.body, octets); assert.equal(vu.headers["Content-Type"], "application/octet-stream");
});

import { couleurHauteur, celluleVersPlateau, z0DepuisDefaut, cheminsDuProjet } from "../js/pages/atelier/relief-plateau.js";

test("teinte du relief : du bas au haut, bornée", () => {
  const bas = couleurHauteur(0, 20), haut = couleurHauteur(20, 20);
  assert.equal(bas.length, 3); assert.notDeepEqual(bas, haut);
  assert.deepEqual(couleurHauteur(99, 20), haut); assert.deepEqual(couleurHauteur(0, 0), bas);
});

test("case de la grille replacée sur le plateau, sans miroir à 90°", () => {
  const g = { pas: 2, u0: -30, v0: -20 };
  proche([celluleVersPlateau(g, 0, 0, { u: 100, v: 100, angle_deg: 0 })], [[71, 81]]);
  proche([celluleVersPlateau(g, 0, 0, { u: 100, v: 100, angle_deg: 90 })], [[119, 71]]);
});

test("réglage d'aiguille par défaut : proposition, jamais devinée", () => {
  assert.equal(z0DepuisDefaut(60, 20), 40);
  assert.equal(z0DepuisDefaut(null, 20), null); assert.equal(z0DepuisDefaut(10, 20), null);
});

test("aperçu : un chemin par élément (un point = un chemin d'un point)", () => {
  assert.deepEqual(cheminsDuProjet([{ type: "point", x: 1, y: 2 }, { type: "cordon", chemin: [[0, 0], [1, 1]] }]), [[[1, 2]], [[0, 0], [1, 1]]]);
});

import { refusEnregistrement } from "../js/pages/atelier/relief-plateau.js";

test("hauteur non descendue : pas d'enregistrement", () => {
  assert.match(refusEnregistrement(0, 5), /Lower the tip/);
  assert.match(refusEnregistrement(4.9, 5), /safety margin/);
  assert.equal(refusEnregistrement(30, 5), null);
});

import { centreMaillage, plateauVers3d, point3dVersPlateau } from "../js/pages/atelier/piece.js";
import { creerSaisie } from "../js/pages/atelier/saisie.js";

test("3D ↔ plateau : aller-retour à 0°, 37° et 90°, hauteur comprise", () => {
  const centre = centreMaillage([[0, 0, 2], [80, 50, 22]]);
  assert.deepEqual(centre, { cx: 40, cy: 25, zmin: 2 });
  for (const angle_deg of [0, 37, 90]) {
    const pose = { u: 150, v: 120, angle_deg };
    const [x, y, z] = plateauVers3d(163, 111, 7, pose, centre);
    assert.equal(z, 9);
    proche([point3dVersPlateau(x, y, z, pose, centre)], [[163, 111, 7]]);
  }
  // sans rotation : v négatif (arrière du plateau) = y du STL plus grand, aucun miroir
  assert.deepEqual(plateauVers3d(160, 110, 0, { u: 150, v: 120, angle_deg: 0 }, centre), [50, 35, 2]);
});

test("appui sur la pièce en 3D : ajoute un point à la courbe en cours, sinon explique", () => {
  const s = creerSaisie({ plateau });
  assert.equal(s.ajouterPointCourbe(10, 10), false); assert.match(s.message, /Curve tool/);
  s.choisirOutil("courbe");
  assert.equal(s.ajouterPointCourbe(10, 10), true); assert.equal(s.ajouterPointCourbe(40, 10), true);
  assert.equal(s.ajouterPointCourbe(9999, 10), false);
  const r = s.validerBrouillon();
  assert.equal(r.ok, true); assert.equal(r.elements[0].forme, "courbe"); assert.equal(r.elements[0].params.points_cles.length, 2);
});

import { brouillonBord, regionDuTriangle } from "../js/pages/atelier/piece.js";

test("bord d'une face : cordon libre ordinaire à la pose courante", () => {
  const b = brouillonBord([[-10, 0], [10, 0], [-10, 0]], { u: 100, v: 50, angle_deg: 90 });
  assert.equal(b.forme, "libre"); assert.equal(b.type, "cordon");
  proche(b.chemin, [[100, 40], [100, 60], [100, 40]]);
  assert.equal(regionDuTriangle([{ id: 4, triangles: [2] }], 2).id, 4);
});

import { approcheDefaut } from "../js/pages/atelier/relief-plateau.js";

test("recette rouverte : pièce conservée, hauteur à reconfirmer", () => {
  const p = nouveau(); p.confirmerHauteur(30);
  const q = creerProjet(recetteInitiale(null));
  q.charger({ id: "r1", version: 1, ...structuredClone(p.etat()) });
  assert.equal(q.etat().piece.z0, null); assert.equal(q.modifie(), false);
});

test("dernier réglage d'aiguille : le robot s'arrête au-dessus, jamais à la hauteur devinée", () => {
  assert.equal(approcheDefaut(30, 5), 25); assert.equal(approcheDefaut(3, 5), 0); assert.equal(approcheDefaut(null, 5), null);
});

// ---------------------------------------------------------------- aiguille

test("la hauteur confirmée porte l'aiguille (contrôle au point haut) ; elle n'est plus envoyée", () => {
  const p = nouveau(); p.confirmerHauteur(30, "abc");
  assert.equal(piece(p).aiguille, "abc");
  assert.ok(!("aiguille" in construireRequete(p.etat(), { sansDosage: true }).piece));
});

test("une autre aiguille annule la hauteur, hors historique ; la même la garde", () => {
  const p = nouveau(); p.confirmerHauteur(30, "abc"); p.deplacer("e1", 1, 0, plateau);
  const avant = piece(p);
  p.verifierAiguille("abc"); assert.equal(piece(p), avant);
  p.verifierAiguille("def"); assert.equal(piece(p).z0, null);
  p.annuler(); assert.equal(p.etat().elements[0].chemin[0][0], 140);     // le pas annulé est le déplacement, pas la vérification
});

test("hauteur confirmée sans empreinte d'aiguille : à régler de nouveau", () => {
  const p = nouveau(); p.confirmerHauteur(30);
  p.verifierAiguille("abc"); assert.equal(piece(p).z0, null);
});

test("corps de l'aperçu : mêmes éléments que l'exécution, et la clé suit l'aiguille", () => {
  const p = nouveau(); p.ajouter([{ type: "point", x: 150, y: 140, params: {} }]);
  const chemins = [[[140, 150], [180, 150]], [[150, 140]]];
  const c = corpsApercu(p.etat(), chemins);
  const [cordon, point] = construireRequete(p.etat(), { sansDosage: true }).elements;
  assert.deepEqual(c.pose, piece(p).pose); assert.deepEqual(c.chemins, chemins); assert.equal(c.hauteur_mm, 5);
  assert.deepEqual(c.trajet, { marge: 20, elements: [{ type: "cordon", points: cordon.points, vitesse_mm_s: cordon.vitesse_mm_s, hauteur_mm: 5 },
    { type: "point", x: 150, y: 140, duree_s: point.duree_s, hauteur_mm: 5 }] });
  assert.notEqual(cleApercu(p.etat(), chemins, "abc"), cleApercu(p.etat(), chemins, "def"));
  assert.notEqual(cleApercu(p.etat(), chemins, "abc"), cleApercu(p.etat(), [], "abc"));
});

test("sans aiguille enregistrée la hauteur ne s'enregistre pas", () => {
  assert.equal(refusAiguille({ enregistree: false }), "Set your needle first (Bench › Needle).");
  assert.equal(refusAiguille(null), "Set your needle first (Bench › Needle).");
  assert.equal(refusAiguille({ enregistree: true }), null);
});

// ---------------------------------------------------------------- suivi : réponses lentes
const attendre = () => new Promise((r) => setTimeout(r, 10));
function suiviPilote() {
  globalThis.document = { createElement: () => ({ getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }), toDataURL: () => "" }) };
  const demandes = [];
  const appeler = (url) => (url.includes("/relief") ? Promise.resolve({ nx: 1, ny: 1, h: [0], hauteur_max: 1, pas: 1, u0: 0, v0: 0 })
    : new Promise((repondre, rejeter) => demandes.push({ repondre: (nom) => repondre({ chemins: [], trajet: [{ nom }] }), rejeter })));
  const p = nouveau();
  return { p, demandes, suivi: creerSuiviPiece({ appeler, projet: p, onChange: () => {}, delaiMs: 0 }) };
}

test("une réponse ancienne n'écrase pas la plus récente, même en erreur", async () => {
  const { p, demandes, suivi } = suiviPilote();
  suivi.suivre(); await attendre();
  p.deplacer("e1", 1, 0, plateau); suivi.suivre(); await attendre();
  p.deplacer("e1", 1, 0, plateau); suivi.suivre(); await attendre();
  assert.equal(demandes.length, 3);
  demandes[2].repondre("neuf"); await attendre();
  demandes[0].repondre("vieux"); demandes[1].rejeter(new Error("vieille erreur")); await attendre();
  assert.deepEqual(suivi.trajet(), [{ nom: "neuf" }]); assert.equal(suivi.erreur(), "");
  suivi.demonter();
});

test("dessin modifié : l'ancien trajet n'est plus jouable en attendant le nouveau", async () => {
  const { p, demandes, suivi } = suiviPilote();
  suivi.suivre(); await attendre(); demandes[0].repondre("un"); await attendre();
  const avant = suivi.trajet(); suivi.suivre(); assert.equal(suivi.trajet(), avant);      // rien changé : on garde
  p.deplacer("e1", 1, 0, plateau); suivi.suivre();
  assert.deepEqual(suivi.trajet(), []);
  suivi.demonter();
});

test("réglage de hauteur : le bouton reste inactif tant que la pointe est trop haute, et dit quoi faire", () => {
  const base = { ici: true, enCours: false, marge: 5 };
  const haut = etatSauvegarde({ ...base, z: 0 });
  assert.equal(haut.actif, false);
  assert.equal(haut.aide, "Tip still too high (Z 0.0): lower it with ▼ Down to the dispensing gap. Saving needs at least Z 5.0 (Z increases going down).");
  assert.deepEqual(etatSauvegarde({ ...base, z: 5 }), { actif: true, aide: "" });
  assert.deepEqual(etatSauvegarde({ ...base, z: null }), { actif: true, aide: "" });       // position inconnue : vérifiée à l'enregistrement
  assert.deepEqual(etatSauvegarde({ ...base, ici: false, z: 0 }), { actif: false, aide: "" });
  assert.deepEqual(etatSauvegarde({ ...base, enCours: true, z: 20 }), { actif: false, aide: "" });
});

// ---- Les éléments posés sur la pièce la suivent (pièce 60 × 40 au centre du plateau : u 130–190, v 130–170).
const avecElements = (brouillons) => { const p = creerProjet(recetteInitiale({ hauteur_depot_mm: 5, hauteur_deplacement_mm: 20 })); p.poserPiece(creerPieceProjet(IMPORT, RELIEF, plateau)); p.ajouter(brouillons); return p; };
const SUR = { type: "cordon", forme: "ligne", chemin: [[140, 150], [180, 150]], params: {} };
const A_COTE = { type: "cordon", forme: "ligne", chemin: [[20, 20], [60, 20]], params: {} };
const rond = { type: "cordon", forme: "cercle", chemin: [[160, 140], [170, 150]], params: { centre: [170, 150], rayon: 10 } };

test("déplacer la pièce emporte ce qui est dessus, pas ce qui est à côté", () => {
  const p = avecElements([SUR, A_COTE, { type: "point", x: 150, y: 140 }, rond]);
  p.reglerPose({ u: 200, v: 160 }, plateau);
  const [sur, aCote, point, cercle] = p.etat().elements;
  proche(sur.chemin, [[180, 160], [220, 160]]);
  proche(aCote.chemin, A_COTE.chemin);
  proche([[point.x, point.y]], [[190, 150]]);
  proche([cercle.params.centre], [[210, 160]]);
});

test("tourner la pièce tourne ce qui est dessus ; Ctrl+Z ramène pièce et éléments", () => {
  const p = avecElements([SUR, { type: "point", x: 180, y: 150 }, rond]);
  p.reglerPose({ angle_deg: 90 }, plateau);
  const [sur, point, cercle] = p.etat().elements;
  proche(sur.chemin, [[160, 130], [160, 170]]);
  proche([[point.x, point.y]], [[160, 170]]);
  proche([cercle.params.centre], [[160, 160]]);
  p.annuler();
  assert.equal(piece(p).pose.angle_deg, 0);
  proche(p.etat().elements[0].chemin, SUR.chemin);
});

test("une courbe tourne avec ses points clés ; une spirale tournée devient un tracé libre", () => {
  const p = avecElements([
    { type: "cordon", forme: "courbe", chemin: [], params: { points_cles: [{ u: 140, v: 150, rayon_mm: 0 }, { u: 180, v: 150, rayon_mm: 0 }], ferme: false } },
    { type: "cordon", forme: "spirale", chemin: [], params: { centre: [160, 150], rayon: 10, tours: 2 } }]);
  const spirale = p.etat().elements[1].chemin;
  p.reglerPose({ angle_deg: 90 }, plateau);
  const [courbe, s] = p.etat().elements;
  proche(courbe.params.points_cles.map((k) => [k.u, k.v]), [[160, 130], [160, 170]]);
  proche([courbe.chemin[0]], [[160, 130]]);
  assert.equal(s.forme, "libre");
  proche(s.chemin, appliquerPose(spirale.map(([u, v]) => [u - 160, v - 150]), { u: 160, v: 150, angle_deg: 90 }));
});

test("un glisser en plusieurs pas n'emporte pas un élément rencontré en route", () => {
  const p = avecElements([SUR, { type: "point", x: 250, y: 150 }]);
  p.debutGeste();
  p.reglerPose({ u: 240 }, plateau);          // la pièce passe sur le point
  p.reglerPose({ u: 300 }, plateau);
  p.finGeste();
  const [sur, point] = p.etat().elements;
  proche(sur.chemin, [[280, 150], [320, 150]]);
  proche([[point.x, point.y]], [[250, 150]]);
  p.annuler();
  proche(p.etat().elements[0].chemin, SUR.chemin);
  assert.equal(piece(p).pose.u, 160);
});

test("positions saisies une à une : un élément recouvert en route n'est pas emporté", () => {
  const p = avecElements([SUR, { type: "point", x: 250, y: 150 }]);
  p.reglerPose({ u: 240 }, plateau);          // saisie « U » : la pièce recouvre le point
  p.marquerPieceVerifiee();                   // change l'objet pièce sans toucher au dessin
  p.reglerPose({ u: 160 }, plateau);
  const [sur, point] = p.etat().elements;
  proche(sur.chemin, SUR.chemin);
  proche([[point.x, point.y]], [[250, 150]]);
});

test("un élément dessiné après un déplacement suit aussi la pièce", () => {
  const p = avecElements([SUR]);
  p.reglerPose({ u: 170 }, plateau);
  p.ajouter([{ type: "point", x: 170, y: 140 }]);
  p.reglerPose({ u: 200 }, plateau);
  proche([[p.etat().elements[1].x, p.etat().elements[1].y]], [[200, 140]]);
});

test("le sens du remplissage tourne avec la pièce", () => {
  const p = avecElements([rond]);
  p.modifierRemplissage(p.etat().elements[0].id, { angle_deg: 30 });
  p.reglerPose({ angle_deg: 90 }, plateau);
  assert.equal(p.etat().elements[0].remplissage.angle_deg, 120);
});
