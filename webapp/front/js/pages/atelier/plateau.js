// Plateau de l'Atelier : taille, position du robot, graduations, vue zoom/pan. Logique pure.
// Repère : u vers la droite, v vers l'avant (en bas à l'écran), en mm. Sans calibration : u = Y robot, v = X robot.
const DEFAUT = { largeur: 320, profondeur: 300 };
const ZOOM_MIN = 1, ZOOM_MAX = 8;

const nombre = (v) => typeof v === "number" && Number.isFinite(v);
const course = (b) => Array.isArray(b) && b.length === 2 && nombre(b[0]) && nombre(b[1]) && b[1] > b[0];

export function plateauDepuisConfig(config) {
  const c = config && typeof config === "object" ? config : {};
  const cal = c.calibration;
  if (cal && nombre(cal.largeur_mm) && nombre(cal.profondeur_mm) && cal.largeur_mm > 0 && cal.profondeur_mm > 0) {
    return { largeur: cal.largeur_mm, profondeur: cal.profondeur_mm, calibre: true };
  }
  const l = c.limites_robot;
  if (l && course(l.x) && course(l.y)) return { largeur: l.y[1] - l.y[0], profondeur: l.x[1] - l.x[0], calibre: false };
  return { ...DEFAUT, calibre: false };
}

export function positionVersPlateau(calibration, position) {
  if (!position || position.perime || !nombre(position.x_mm) || !nombre(position.y_mm)) return null;
  if (!calibration) return [position.y_mm, position.x_mm];
  const [ox, oy] = calibration.origine, [eux, euy] = calibration.eu, [evx, evy] = calibration.ev;
  const dx = position.x_mm - ox, dy = position.y_mm - oy;
  return [dx * eux + dy * euy, dx * evx + dy * evy];
}

export function graduations(largeur, profondeur, pas = 50) {
  const entre = (max) => { const r = []; for (let v = pas; v < max; v += pas) r.push(v); return r; };
  return { u: entre(largeur), v: entre(profondeur) };
}

export const vueInitiale = () => ({ zoom: 1, cu: null, cv: null });

const borner = (v, a, b) => Math.min(b, Math.max(a, v));

function normaliser(plateau, vue) {
  const zoom = borner(nombre(vue.zoom) ? vue.zoom : 1, ZOOM_MIN, ZOOM_MAX);
  const w = plateau.largeur / zoom, h = plateau.profondeur / zoom;
  const cu = borner(nombre(vue.cu) ? vue.cu : plateau.largeur / 2, w / 2, plateau.largeur - w / 2);
  const cv = borner(nombre(vue.cv) ? vue.cv : plateau.profondeur / 2, h / 2, plateau.profondeur - h / 2);
  return { zoom, cu, cv, w, h };
}

export function boiteVue(plateau, vue) {
  const n = normaliser(plateau, vue);
  return { x: n.cu - n.w / 2, y: n.cv - n.h / 2, w: n.w, h: n.h };
}

export function zoomerAutour(plateau, vue, facteur, [u, v]) {
  const avant = boiteVue(plateau, vue);
  const zoom = borner((normaliser(plateau, vue).zoom) * facteur, ZOOM_MIN, ZOOM_MAX);
  const w = plateau.largeur / zoom, h = plateau.profondeur / zoom;
  const x = u - ((u - avant.x) / avant.w) * w, y = v - ((v - avant.y) / avant.h) * h;
  const n = normaliser(plateau, { zoom, cu: x + w / 2, cv: y + h / 2 });
  return { zoom: n.zoom, cu: n.cu, cv: n.cv };
}

export function deplacerVue(plateau, vue, du, dv) {
  const n = normaliser(plateau, vue);
  const m = normaliser(plateau, { zoom: n.zoom, cu: n.cu + du, cv: n.cv + dv });
  return { zoom: m.zoom, cu: m.cu, cv: m.cv };
}
