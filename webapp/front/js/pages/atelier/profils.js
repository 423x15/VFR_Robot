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
  return { type: "constant", debit_v: borner(fini(profil.debit_v)) };
}

export function libelleProfil(profil) {
  if (profil.type === "rampe") return `rampe ${nombre(profil.debut_v)}→${nombre(profil.fin_v)} V`;
  if (profil.type === "sinus") return `sinus ${nombre(profil.min_v)}–${nombre(profil.max_v)} V / ${nombre(profil.periode_mm)} mm`;
  if (profil.type === "perso") return `perso · ${profil.noeuds.length} nœuds`;
  return `${decimale(profil.debit_v, 1)} V`;
}

export const borneVitesse = (v) => bornerNum(v, 1, 100);
export const borneDuree = (v) => bornerNum(v === "" ? NaN : v, 0.05, 60);
export const borneZ = (v) => bornerNum(v, 0, Infinity);
