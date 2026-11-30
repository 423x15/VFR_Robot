// Suivi du pointeur (écran Manuel) : on attrape le point rouge (position du robot) au doigt ou au stylet et le robot le suit.
// Logique pure : conversions de repère et règles de saisie. Les règles de sécurité (vitesse, longueur des pas, Z constant,
// limites de course, garde sans nouvelles) sont côté serveur (services/manuel.py, services/robot.py).

export const RAYON_SAISIE_PX = 44;        // distance écran max entre le doigt et le point rouge pour l'attraper (cible tactile)
export const PERIODE_ENVOI_MS = 40;       // au plus un message de cible toutes les 40 ms pendant le glissement
export const PERIODE_RAPPEL_MS = 100;     // la cible est renvoyée toutes les 100 ms tant que le point est tenu (garde du serveur : 0,6 s)

// Le plateau du Manuel est dans le repère du robot : horizontal = Y, vertical = X (X+ vers le bas).
export const cibleRobot = (svgX, svgY) => ({ x_mm: svgY, y_mm: svgX });
export const pointSvg = (position) => [position.y_mm, position.x_mm];

const borne = (v, [a, b]) => Math.min(b, Math.max(a, v));

// Cible ramenée à la course du robot (le serveur borne aussi : ceci évite seulement d'afficher une cible hors plateau).
export function cibleBornee(cible, limites) {
  const l = limites || {};
  const x = Array.isArray(l.x) ? l.x : [0, 300], y = Array.isArray(l.y) ? l.y : [0, 320];
  return { x_mm: borne(cible.x_mm, x), y_mm: borne(cible.y_mm, y) };
}

// Le doigt est-il assez près du point rouge (distance en pixels écran) pour l'attraper ?
export function peutAttraper(doigtPx, marqueurPx, rayonPx = RAYON_SAISIE_PX) {
  if (!doigtPx || !marqueurPx) return false;
  return Math.hypot(doigtPx[0] - marqueurPx[0], doigtPx[1] - marqueurPx[1]) <= rayonPx;
}

// Message à envoyer au serveur pour une cible (déjà bornée), ou null si elle n'est pas exploitable.
export function messageSuivi(cible) {
  if (!cible || !Number.isFinite(cible.x_mm) || !Number.isFinite(cible.y_mm)) return null;
  return { type: "suivi", x: cible.x_mm, y: cible.y_mm };
}

// Limiteur d'envoi : `deposer(cible, maintenant)` renvoie le message à envoyer maintenant, ou null s'il est trop tôt
// (la dernière cible est alors reprise par le rappel périodique). `rappeler(maintenant)` renvoie la dernière cible à renvoyer.
export function creerLimiteur(periodeMs = PERIODE_ENVOI_MS) {
  let derniere = null, dernierEnvoi = -Infinity;
  return {
    deposer(cible, maintenant) {
      derniere = cible;
      if (maintenant - dernierEnvoi < periodeMs) return null;
      dernierEnvoi = maintenant;
      return messageSuivi(cible);
    },
    rappeler(maintenant) {
      if (!derniere) return null;
      dernierEnvoi = maintenant;
      return messageSuivi(derniere);
    },
    cible: () => derniere,
    vider() { derniere = null; dernierEnvoi = -Infinity; },
  };
}
