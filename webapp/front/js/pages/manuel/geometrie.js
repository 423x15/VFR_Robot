// Vue du plateau pour l'écran Manuel : logique pure. Horizontal = Y du robot, vertical = X (X+ vers le bas).
const COURSE = { x: [0, 300], y: [0, 320] };

export function vuePlateau({ limites, calibration, position } = {}) {
  const { x: [x0, x1], y: [y0, y1] } = { ...COURSE, ...(limites || {}) };
  let polygone = null;
  const c = calibration && calibration.coins_robot;
  if (c && c.arriere_gauche && c.arriere_droit && c.avant_gauche) {
    const [ag, ad, avg] = [c.arriere_gauche, c.arriere_droit, c.avant_gauche];
    const quatrieme = [ad[0] + avg[0] - ag[0], ad[1] + avg[1] - ag[1]];
    polygone = [ag, ad, quatrieme, avg].map(([x, y]) => [y, x]);
  }
  const ok = position && Number.isFinite(position.x_mm) && Number.isFinite(position.y_mm);
  return { vue: { x: y0, y: x0, w: y1 - y0, h: x1 - x0 }, polygone, point: ok ? [position.y_mm, position.x_mm] : null };
}

// Graduations (en mm) à afficher sur les axes : multiples de `pas` strictement dans la course.
export function graduations(limites, pas = 50) {
  const { x: [x0, x1], y: [y0, y1] } = { ...COURSE, ...(limites || {}) };
  const entre = (a, b) => { const r = []; for (let v = Math.ceil((a + 1) / pas) * pas; v < b; v += pas) r.push(v); return r; };
  return { horizontales: entre(y0, y1), verticales: entre(x0, x1) };
}
