// État global : badges (logique pure) et store alimenté par GET /api/etat.
export function badgesDepuis(etat) {
  if (!etat) {
    const b = { texte: "Serveur injoignable", classe: "b-err" };
    return { robot: { ...b }, doseur: { ...b } };
  }
  const r = etat.robot, d = etat.doseur;
  const robot = !r.connecte ? { texte: "Robot déconnecté", classe: "b-idle" }
    : !r.arme ? { texte: "Robot connecté", classe: "b-warn" }
    : { texte: "Robot armé", classe: "b-ok" };
  const doseur = !d.connecte ? { texte: "Doseur déconnecté", classe: "b-idle" }
    : d.defaut ? { texte: "Défaut doseur", classe: "b-err" }
    : { texte: "Doseur prêt", classe: "b-ok" };
  return { robot, doseur };
}

export function creerStore(appeler, periodeMs = 1000, minuteur = globalThis) {
  let courant = null;
  let abonnes = [];
  let id = null;

  async function rafraichir() {
    try { courant = await appeler("/api/etat"); } catch (e) { courant = null; }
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
