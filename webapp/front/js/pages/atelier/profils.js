// Profils de débit d'un cordon et bornes des réglages de l'Atelier. Logique pure.
import { borner } from "../manuel/debit.js";
import { decimale } from "../../format.js";

export const PROFILS = ["constant", "rampe", "sinus", "perso"];

const nombre = (n) => (Number.isInteger(n) ? String(n) : decimale(n, 1));
const fini = (v) => (typeof v === "number" ? v : Number(v));
const bornerNum = (v, min, max) => {
  const n = fini(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

export function profilParDefaut(type, debitV) {
  const d = borner(debitV);
  if (type === "rampe") return { type, debut_v: d, fin_v: borner(d + 2) };
  if (type === "sinus") return { type, min_v: d, max_v: borner(d + 2), periode_mm: 20 };
  if (type === "perso") return { type, noeuds: [[0, d], [1, d]] };
  return { type: "constant", debit_v: d };
}

export function normaliserProfil(profil) {
  if (profil.type === "rampe") return { type: "rampe", debut_v: borner(fini(profil.debut_v)), fin_v: borner(fini(profil.fin_v)) };
  if (profil.type === "sinus") {
    return { type: "sinus", min_v: borner(fini(profil.min_v)), max_v: borner(fini(profil.max_v)), periode_mm: bornerNum(profil.periode_mm, 1, 1000) };
  }
  if (profil.type === "perso") {
    const noeuds = (profil.noeuds || []).map(([f, v]) => [bornerNum(f, 0, 1), borner(fini(v))]).sort((a, b) => a[0] - b[0]);
    while (noeuds.length < 2) noeuds.push(noeuds.length ? [1, noeuds[0][1]] : [0, 0]);
    return { type: "perso", noeuds };
  }
  if (profil.type === "peinture") {
    const echantillons = (profil.echantillons || []).map((v) => borner(fini(v)));
    if (echantillons.length < 2) return { type: "constant", debit_v: borner(fini(profil.base_v)) };
    return { type: "peinture", base_v: borner(fini(profil.base_v)), echantillons };
  }
  return { type: "constant", debit_v: borner(fini(profil.debit_v)) };
}

export function libelleProfil(profil) {
  if (profil.type === "rampe") return `ramp ${nombre(profil.debut_v)}→${nombre(profil.fin_v)} V`;
  if (profil.type === "sinus") return `sine ${nombre(profil.min_v)}–${nombre(profil.max_v)} V / ${nombre(profil.periode_mm)} mm`;
  if (profil.type === "perso") return `custom · ${profil.noeuds.length} nodes`;
  if (profil.type === "peinture") return "painted";
  return `${decimale(profil.debit_v, 1)} V`;
}

export const borneVitesse = (v) => bornerNum(v, 1, 100);
// Rampe de jonction (mêmes bornes que le serveur).
export const borneJonction = (v) => bornerNum(v, 5, 100);
export const borneCourbure = (v) => (Number.isFinite(Number(v)) ? Math.round(bornerNum(v, -4, 4)) : 0);
// Minimum 0,1 s : le relais du doseur travaille au dixième de seconde (0,05 s donnerait 0 → erreur en plein tracé).
export const borneDuree = (v) => bornerNum(v === "" ? NaN : v, 0.1, 60);
export const borneZ = (v) => bornerNum(v, 0, Infinity);
// Hauteurs en mm au-dessus de la surface (mêmes bornes que le serveur) : dépôt 0,2–100, déplacement 0,5–100, épaisseur 0–100.
export const borneHauteur = (v) => bornerNum(v, 0.2, 100);
export const borneHauteurDeplacement = (v) => bornerNum(v, 0.5, 100);
export const borneEpaisseur = (v) => bornerNum(v, 0, 100);
// Avance du dosage sur le départ du robot (s) : 0 = en même temps ; le serveur borne aussi à 0–2 s.
export const borneLatence = (v) => bornerNum(v === "" ? NaN : v, 0, 2);

// ---------------------------------------------------------------- courbe de débit le long du parcours
// Abscisse = fraction (0–1) de la longueur du cordon, ordonnée = tension en V.
const ECART_MIN = 0.001;     // écart minimal entre deux nœuds (fraction de la longueur)

export function tensionA(profil, f, longueurMm) {
  if (profil.type === "rampe") return profil.debut_v + (profil.fin_v - profil.debut_v) * f;
  if (profil.type === "sinus") {
    const milieu = (profil.min_v + profil.max_v) / 2, amplitude = (profil.max_v - profil.min_v) / 2;
    return milieu + amplitude * Math.sin((2 * Math.PI * f * longueurMm) / profil.periode_mm);
  }
  if (profil.type === "peinture") {
    const e = profil.echantillons, x = Math.min(1, Math.max(0, f)) * (e.length - 1), i = Math.min(e.length - 2, Math.floor(x));
    return e[i] + (e[i + 1] - e[i]) * (x - i);
  }
  if (profil.type === "perso") {
    const n = profil.noeuds;
    if (f <= n[0][0]) return n[0][1];
    for (let i = 1; i < n.length; i++) {
      if (f <= n[i][0]) {
        const [f0, v0] = n[i - 1], [f1, v1] = n[i];
        return v0 + ((v1 - v0) * (f - f0)) / (f1 - f0);
      }
    }
    return n[n.length - 1][1];
  }
  return profil.debit_v;
}

export function courbe(profil, longueurMm, n = 100) {
  return Array.from({ length: n + 1 }, (_, i) => [i / n, tensionA(profil, i / n, longueurMm)]);
}

// Passer en « Perso » garde la courbe courante (nœuds de départ) au lieu de repartir d'une droite.
export function profilPersoDepuis(profil, longueurMm, debitV) {
  if (!profil) return { type: "perso", noeuds: [[0, borner(debitV)], [1, borner(debitV)]] };
  if (profil.type === "perso") return profil;
  if (profil.type === "constant") return { type: "perso", noeuds: [[0, profil.debit_v], [1, profil.debit_v]] };
  if (profil.type === "rampe") return { type: "perso", noeuds: [[0, profil.debut_v], [1, profil.fin_v]] };
  if (profil.type === "peinture") return { type: "perso", noeuds: courbe(profil, longueurMm, 24).map(([f, v]) => [f, borner(v)]) };
  const segments = Math.min(40, Math.max(8, Math.ceil((longueurMm / profil.periode_mm) * 8)));
  return { type: "perso", noeuds: courbe(profil, longueurMm, segments).map(([f, v]) => [f, borner(v)]) };
}

export function ajouterNoeudPerso(profil, f, v) {
  const fr = Math.min(1 - ECART_MIN, Math.max(ECART_MIN, f));
  const noeuds = [...profil.noeuds.map((n) => [...n]), [fr, borner(v)]].sort((a, b) => a[0] - b[0]);
  return { type: "perso", noeuds };
}

export function deplacerNoeudPerso(profil, i, f, v) {
  const noeuds = profil.noeuds.map((n) => [...n]);
  const dernier = noeuds.length - 1;
  if (i === 0) noeuds[0] = [0, borner(v)];
  else if (i === dernier) noeuds[dernier] = [1, borner(v)];
  else {
    const fr = Math.min(noeuds[i + 1][0] - ECART_MIN, Math.max(noeuds[i - 1][0] + ECART_MIN, f));
    noeuds[i] = [fr, borner(v)];
  }
  return { type: "perso", noeuds };
}

export function retirerNoeudPerso(profil, i) {
  if (i <= 0 || i >= profil.noeuds.length - 1 || profil.noeuds.length <= 2) return profil;
  return { type: "perso", noeuds: profil.noeuds.filter((_, k) => k !== i) };
}

// Poignées éditables du profil : [indice, fraction du parcours, tension]. Le sinus se règle en champs (aucune poignée).
export function poigneesProfil(profil) {
  if (profil.type === "perso") return profil.noeuds.map(([f, v], i) => [i, f, v]);
  if (profil.type === "rampe") return [[0, 0, profil.debut_v], [1, 1, profil.fin_v]];
  if (profil.type === "constant") return [[0, 0.5, profil.debit_v]];
  return [];
}
