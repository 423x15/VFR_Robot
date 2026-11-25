// Débit du doseur (consigne en volts) : logique pure.
export const PAS_DEBIT_V = 0.1;
const DEFAUT_V = 3;

export function borner(v) {
  const n = typeof v === "number" ? v : Number.NaN;
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(10, Math.max(0, n)) * 10) / 10;
}

export function ajuster(v, delta) {
  return borner(Math.round(borner(v) * 10 + delta) / 10);
}

export function formater(v) {
  return borner(v).toFixed(1).replace(".", ",");
}

// Débit au montage : celui du doseur s'il est connu, sinon la tension de la première touche « maintenir », sinon 3 V.
export function debitInitial(etat, touches) {
  const lu = etat && etat.doseur && etat.doseur.debit_v;
  if (typeof lu === "number" && Number.isFinite(lu)) return borner(lu);
  const t = (touches || []).find((x) => x.action === "doseur_maintenu" && x.params && typeof x.params.tension_v === "number");
  return t ? borner(t.params.tension_v) : DEFAUT_V;
}
