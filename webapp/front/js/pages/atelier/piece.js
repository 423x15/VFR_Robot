// Cordon issu d'une pièce STL : logique pure. `chemin_local` est centré sur la pièce (u à droite, v vers l'avant) ;
// la pose {u, v, angle_deg} la place sur le plateau (angle positif = sens horaire à l'écran).
export function appliquerPose(points, { u, v, angle_deg }) {
  const a = (angle_deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return points.map(([x, y]) => [u + x * c - y * s, v + x * s + y * c]);
}

export const estPiece = (e) => !!e && e.type === "cordon" && e.forme === "piece" && !!e.params && Array.isArray(e.params.chemin_local)
  && !!e.params.pose;
export const cheminPiece = (params) => appliquerPose(params.chemin_local, params.pose);
export const empreintePiece = (params) => appliquerPose(params.empreinte, params.pose);

export function brouillonPiece(trajectoire, nom, plateau) {
  const { chemin_local, empreinte, hauteur_piece_mm, profondeur_face_mm } = trajectoire;
  const params = { nom, chemin_local, empreinte, hauteur_piece_mm, profondeur_face_mm,
    pose: { u: plateau.largeur / 2, v: plateau.profondeur / 2, angle_deg: 0 } };
  return { type: "cordon", forme: "piece", chemin: cheminPiece(params), params };
}

// Un cordon de pièce n'hérite jamais du Z de dépôt de la recette (réglé pour le plateau nu).
export const zPieceManquant = (e) => !!e && e.forme === "piece" && !Number.isFinite(e.z_depot_mm);

export function hauteurPieceMax(elements) {
  const h = elements.filter(estPiece).map((e) => e.params.hauteur_piece_mm).filter(Number.isFinite);
  return h.length ? Math.max(...h) : null;
}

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
