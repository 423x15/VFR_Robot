// Pièce STL posée sur le plateau : objet du projet (une seule à la fois). Logique pure.
// Repère local de la pièce : centré, u à droite, v vers l'avant ; la pose {u, v, angle_deg} la place sur le plateau
// (angle positif = sens horaire à l'écran). `z0` = hauteur enregistrée au-dessus du point le plus haut ; null = à régler.
export function appliquerPose(points, { u, v, angle_deg }) {
  const a = (angle_deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return points.map(([x, y]) => [u + x * c - y * s, v + x * s + y * c]);
}

export const MARGE_DEFAUT_MM = 5;
export function creerPieceProjet(importe, relief, plateau) {
  return { id: importe.id, nom: importe.nom, pose: { u: plateau.largeur / 2, v: plateau.profondeur / 2, angle_deg: 0 }, z0: null,
    marge: MARGE_DEFAUT_MM, hauteur_max: relief.hauteur_max, empreinte: relief.empreinte_locale, point_haut: relief.point_haut_local };
}

export const empreintePiece = (piece) => appliquerPose(piece.empreinte, piece.pose);
// Plateau → repère local de la pièce (inverse de `appliquerPose`).
function versLocal([pu, pv], { u, v, angle_deg }) {
  const a = (angle_deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), du = pu - u, dv = pv - v;
  return [du * c + dv * s, -du * s + dv * c];
}
// Un point du plateau qui suit la pièce quand sa pose passe de `avant` à `apres`.
export const repositionner = (p, avant, apres) => appliquerPose([versLocal(p, avant)], apres)[0];
// L'élément est-il posé sur la pièce (tout entier dans son empreinte, à 0,5 mm près) ?
export function elementSurPiece(element, piece) {
  const demiL = Math.max(...piece.empreinte.map((q) => Math.abs(q[0]))) + 0.5;
  const demiP = Math.max(...piece.empreinte.map((q) => Math.abs(q[1]))) + 0.5;
  const points = element.type === "point" ? [[element.x, element.y]] : element.chemin;
  return points.length > 0 && points.every((p) => { const [x, y] = versLocal(p, piece.pose); return Math.abs(x) <= demiL && Math.abs(y) <= demiP; });
}
export const pointHautPiece = (piece) => appliquerPose([piece.point_haut], piece.pose)[0];

const fini = (v) => typeof v === "number" && Number.isFinite(v);
const paire = (p) => Array.isArray(p) && p.length === 2 && p.every(fini);
export const pieceValide = (p) => !!p && typeof p.id === "string" && !!p.pose && fini(p.pose.u) && fini(p.pose.v) && fini(p.pose.angle_deg)
  && (p.z0 === null || fini(p.z0)) && fini(p.marge) && fini(p.hauteur_max) && paire(p.point_haut) && Array.isArray(p.empreinte) && p.empreinte.every(paire);

// Vue 3D (repère du STL) ↔ plateau : `centre` = boîte englobante du maillage, h = hauteur au-dessus du dessous de la pièce.
export function centreMaillage(sommets) {
  const bornes = [0, 1, 2].map((k) => { let a = Infinity, b = -Infinity; for (const s of sommets) { a = Math.min(a, s[k]); b = Math.max(b, s[k]); } return [a, b]; });
  return { cx: (bornes[0][0] + bornes[0][1]) / 2, cy: (bornes[1][0] + bornes[1][1]) / 2, zmin: bornes[2][0] };
}
export function plateauVers3d(u, v, h, pose, { cx, cy, zmin }) {
  const a = (pose.angle_deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), du = u - pose.u, dv = v - pose.v;
  return [cx + du * c + dv * s, cy - (-du * s + dv * c), zmin + h];
}
export function point3dVersPlateau(x, y, z, pose, { cx, cy, zmin }) {
  return [...appliquerPose([[x - cx, cy - y]], pose)[0], z - zmin];
}

export const regionDuTriangle = (regions, index) => regions.find((r) => r.triangles.includes(index)) || null;
// Bord d'une face (repère local) -> cordon libre ordinaire, qu'on retouche comme les autres.
export const brouillonBord = (bord, pose) => ({ type: "cordon", forme: "libre", chemin: appliquerPose(bord, pose), params: {} });

export const faceDuTriangle = (faces, index) => { const f = faces.find((x) => x.triangles.includes(index)); return f ? f.id : null; };

// Chemin local (u à droite, v vers l'avant, centré) replacé dans le repère de la pièce pour la vue 3D.
export function trace3d(chemin_local, sommets, z) {
  const centre = (k) => { let a = Infinity, b = -Infinity; for (const s of sommets) { a = Math.min(a, s[k]); b = Math.max(b, s[k]); } return (a + b) / 2; };
  const cx = centre(0), cy = centre(1);
  return chemin_local.map(([u, v]) => [cx + u, cy - v, z]);
}

const nombre = (v) => String(Math.round(v * 10) / 10);
export function libelleFace(f) {
  const nature = f.nature === "ring" && f.largeur_mm ? `Ring · ${nombre(f.largeur_mm)} mm wide`
    : `${f.nature === "other" ? "Unsupported face" : f.nature === "ring" ? "Ring" : "Plain face"} · ${Math.round(f.aire_mm2)} mm²`;
  return `${nature} · ${f.profondeur_mm > 0 ? `${nombre(f.profondeur_mm)} mm below the top` : "top"}`;
}

export function avertissementUnites([dx, dy, dz], plateau) {
  return Math.min(dx, dy, dz) < 5 || dx > plateau.largeur || dy > plateau.profondeur ? "Check units: the file is read in millimetres." : null;
}
