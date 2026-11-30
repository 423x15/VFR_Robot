// État global : badges (logique pure) et store alimenté par GET /api/etat.
export function badgesDepuis(etat) {
  if (!etat) {
    const b = { texte: "Server unreachable", classe: "b-err" };
    return { robot: { ...b }, doseur: { ...b } };
  }
  const r = etat.robot, d = etat.doseur;
  // Une liaison simulée ne dépose rien : elle ne doit jamais ressembler à une liaison réelle.
  const robot = !r.connecte ? { texte: "Robot disconnected", classe: "b-idle" }
    : r.simule ? { texte: "Robot simulated", classe: "b-warn" }
    : !r.arme ? { texte: "Robot connected", classe: "b-warn" }
    : { texte: "Robot armed", classe: "b-ok" };
  const doseur = !d.connecte ? { texte: "Doser disconnected", classe: "b-idle" }
    : d.defaut ? { texte: "Doser fault", classe: "b-err" }
    : d.simule ? { texte: "Doser simulated", classe: "b-warn" }
    : { texte: "Doser ready", classe: "b-ok" };
  return { robot, doseur };
}

const DELAI_MS = 2000;

export function creerStore(appeler, periodeMs = 1000, minuteur = globalThis) {
  let courant = null;
  let abonnes = [];
  let id = null;
  let enCours = false;

  // Un seul appel à la fois (sinon un serveur lent s'empile devant les requêtes ARRÊT) et un délai maximal de 2 s :
  // sans réponse à temps, l'état devient « inconnu » (null) au lieu de rester figé sur d'anciennes valeurs vertes.
  async function rafraichir() {
    if (enCours) return;
    enCours = true;
    try { courant = await appeler("/api/etat", { delaiMs: DELAI_MS }); } catch (e) { courant = null; }
    enCours = false;
    for (const fn of abonnes) fn(courant);
  }

  return {
    abonner(fn) {
      abonnes.push(fn);
      return () => { abonnes = abonnes.filter((x) => x !== fn); };
    },
    rafraichir,
    demarrer() {
      if (id !== null) return;
      id = minuteur.setInterval(rafraichir, periodeMs);
      rafraichir();
    },
    arreter() {
      if (id === null) return;
      minuteur.clearInterval(id);
      id = null;
    },
    courant: () => courant,
  };
}
