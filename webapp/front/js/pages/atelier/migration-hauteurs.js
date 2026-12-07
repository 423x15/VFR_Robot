// Projets et recettes d'avant le 2026-12-07 : hauteurs en Z ABSOLUS du robot (z_depot_mm, z_deplacement_mm, z_mm des points clés,
// profil_z). Depuis, l'Atelier ne garde que des hauteurs en mm au-dessus de la surface ; le serveur calcule les Z à partir du zéro
// du plateau. Logique pure. Sans zéro mesuré on ne devine rien : les anciennes clés restent et le Lancer est refusé.
import { pointAFraction } from "./hauteur.js";
import { borneHauteur, borneHauteurDeplacement } from "./profils.js";

const fini = (v) => typeof v === "number" && Number.isFinite(v);
const arrondi = (v) => Math.round(v * 100) / 100;

export function zPlateau(calib, u, v) {
  const p = calib && calib.plan_z;
  return p ? p.z0 + p.gu * u + p.gv * v : null;
}

// Vrai si le projet porte encore des Z absolus (à convertir).
export function aDesZAbsolus({ recette = {}, elements = [] }) {
  if (fini(recette.z_depot_mm) || fini(recette.z_deplacement_mm)) return true;
  return elements.some((e) => fini(e.z_depot_mm) || !!e.profil_z
    || (e.params && Array.isArray(e.params.points_cles) && e.params.points_cles.some((k) => fini(k.z_mm))));
}

function centre(e) {
  if (e.type === "point") return [e.x, e.y];
  const n = e.chemin.length;
  return [e.chemin.reduce((s, p) => s + p[0], 0) / n, e.chemin.reduce((s, p) => s + p[1], 0) / n];
}

// {recette, elements, converti, ajustes} : `ajustes` = nombre de hauteurs ramenées dans les bornes (une ancienne valeur sous le
// plateau, par exemple). Avec une pièce STL les anciens Z n'étaient pas utilisés (le serveur partait de la hauteur enseignée) :
// ils sont simplement retirés, les hauteurs par défaut s'appliquent.
export function convertirHauteurs({ recette, elements, piece = null }, calib) {
  if (!aDesZAbsolus({ recette, elements }) || !calib || !calib.plan_z) return { recette, elements, converti: false, ajustes: 0 };
  let ajustes = 0;
  const vers = (z, u, v, borne) => {
    const h = arrondi(zPlateau(calib, u, v) - z), b = borne(h);
    if (b !== h) ajustes++;
    return b;
  };
  const milieu = [(calib.largeur_mm || 0) / 2, (calib.profondeur_mm || 0) / 2];
  const { z_depot_mm, z_deplacement_mm, ...r } = recette;
  const nouvelle = { epaisseur_mm: 0, ...r };
  if (fini(z_depot_mm) && !piece) nouvelle.hauteur_mm = vers(z_depot_mm, ...milieu, borneHauteur);
  if (fini(z_deplacement_mm) && !piece) nouvelle.hauteur_deplacement_mm = vers(z_deplacement_mm, ...milieu, borneHauteurDeplacement);
  const els = elements.map((e) => {
    const { z_depot_mm: z, profil_z, ...reste } = e;
    const sortie = { ...reste };
    if (fini(z) && !piece) sortie.hauteur_mm = vers(z, ...centre(e), borneHauteur);
    else if ("z_depot_mm" in e) sortie.hauteur_mm = null;
    if (profil_z && Array.isArray(profil_z.reperes) && !piece) {
      sortie.profil_h = { reperes: profil_z.reperes.map(([f, zf]) => [f, vers(zf, ...pointAFraction(e.chemin, f), borneHauteur)]) };
    }
    if (e.params && Array.isArray(e.params.points_cles)) {
      sortie.params = { ...e.params, points_cles: e.params.points_cles.map(({ z_mm, ...k }) =>
        (fini(z_mm) && !piece ? { ...k, h_mm: vers(z_mm, k.u, k.v, borneHauteur) } : k)) };
    }
    return sortie;
  });
  return { recette: nouvelle, elements: els, converti: true, ajustes };
}
