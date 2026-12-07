// Objet saisissable sur le plateau (image importée, pièce posée) : logique pure.
// Un objet : {etat() -> {u, v, demiL, demiP, angle}, echelle (poignées d'angle), rotation (poignée au-dessus), appliquer(etat),
// toucher(u, v) (appui sans glisser), debut(), fin()}. Angle en degrés, sens horaire à l'écran (v vers le bas), comme la pose.
const rad = (d) => (d * Math.PI) / 180;
const versLocal = ({ u, v, angle }, x, y) => {
  const a = rad(angle), dx = x - u, dy = y - v;
  return [dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a)];
};
const versPlateau = ({ u, v, angle }, lx, ly) => {
  const a = rad(angle);
  return [u + lx * Math.cos(a) - ly * Math.sin(a), v + lx * Math.sin(a) + ly * Math.cos(a)];
};
const DISTANCE_ROTATION_PX = 28;

// Coins (plateau), milieu du bord haut, position de la poignée de rotation ; `px` = mm par pixel écran.
export function cadreManip(manip, px) {
  const e = manip.etat(), { demiL: l, demiP: p } = e;
  return {
    coins: [[-l, -p], [l, -p], [l, p], [-l, p]].map(([x, y]) => versPlateau(e, x, y)),
    milieuHaut: versPlateau(e, 0, -p),
    rotation: versPlateau(e, 0, -p - DISTANCE_ROTATION_PX * px),
  };
}

// Ce que saisit un appui en (u, v) : "rotation", "coin", "deplacer" ou null.
export function poigneeSous(manip, u, v, px) {
  const e = manip.etat(), c = cadreManip(manip, px), r = 12 * px;
  if (manip.rotation && Math.hypot(u - c.rotation[0], v - c.rotation[1]) <= r) return "rotation";
  if (manip.echelle && c.coins.some(([x, y]) => Math.hypot(u - x, v - y) <= r)) return "coin";
  const [lx, ly] = versLocal(e, u, v);
  const marge = 6 * px;                                      // une pièce fine (5 mm) reste facile à attraper
  return Math.abs(lx) <= e.demiL + marge && Math.abs(ly) <= e.demiP + marge ? "deplacer" : null;
}

// Nouvel état pendant un glisser : `etat0` = état au début, `depart` -> `p` = pointeur (plateau).
export function geste(prise, etat0, depart, p) {
  if (prise === "deplacer") return { ...etat0, u: etat0.u + p[0] - depart[0], v: etat0.v + p[1] - depart[1] };
  if (prise === "coin") {                                    // le coin opposé reste en place, proportions gardées
    const [lx, ly] = versLocal(etat0, ...depart);
    const o = versPlateau(etat0, -Math.sign(lx || 1) * etat0.demiL, -Math.sign(ly || 1) * etat0.demiP);
    const d0 = Math.hypot(depart[0] - o[0], depart[1] - o[1]), d1 = Math.hypot(p[0] - o[0], p[1] - o[1]);
    const f = d0 > 0 ? Math.max(0.05, d1 / d0) : 1;
    return { ...etat0, u: o[0] + (etat0.u - o[0]) * f, v: o[1] + (etat0.v - o[1]) * f, demiL: etat0.demiL * f, demiP: etat0.demiP * f };
  }
  if (prise === "rotation") {                                // la poignée est « au-dessus » (local -v) : angle du pointeur
    const a = (Math.atan2(p[1] - etat0.v, p[0] - etat0.u) * 180) / Math.PI + 90;
    const arrondi = Math.round(a);
    return { ...etat0, angle: ((arrondi % 360) + 540) % 360 - 180 };
  }
  return etat0;
}
