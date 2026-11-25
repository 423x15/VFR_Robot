// Logique pure du pilotage manuel : appuis/relâchements (touches ou boutons) -> messages du WebSocket /ws/manuel.
// Aucun accès au navigateur. Règles de sécurité : un seul axe à la fois, deux sens opposés = arrêt,
// tout s'arrête sur toutArreter() (perte de focus, onglet masqué, liaison tombée, case de sécurité décochée).
export function creerPilote({ envoyer, getNiveau, getPasMm, getModePas, getDebit, onDebit,
  onNiveauSuivant, onPasSuivant, onChange, horloge = Date.now }) {
  const tenues = new Map();      // id -> liaison, pour tout appui en cours (même ignoré)
  const actifs = new Set();      // ids dont l'appui a réellement démarré un JOG ou un dosage maintenu
  let actif = false;
  let verrouille = false;        // dosage lancé par Start : continue sans touche tenue
  let debutVerrou = 0;
  let conflit = false;           // sens opposés demandés : plus aucun JOG tant que tout n'est pas relâché

  const signaler = () => onChange && onChange({ tenues: [...tenues.keys()], liaisons: [...tenues.values()], verrouille });
  const jogsTenus = () => [...actifs].map((i) => tenues.get(i)).filter((l) => l.action === "robot_continu");
  const dosageTenu = () => [...actifs].some((i) => tenues.get(i).action === "doseur_maintenu");
  const envoyerPas = (p) => envoyer({ type: "pas", axe: p.axe, sens: p.sens, pas_mm: getPasMm() });

  function presser(id, liaison, pasAPas = false) {
    if (!actif || tenues.has(id)) return;
    const { action, params = {} } = liaison;
    if (action === "robot_continu" || action === "robot_pas") {
      if (action === "robot_pas" || pasAPas || getModePas()) { envoyerPas(params); tenues.set(id, liaison); signaler(); return; }
      const jogs = jogsTenus();
      if (jogs.some((l) => l.params.axe === params.axe && l.params.sens === -params.sens)) {
        conflit = true; envoyer({ type: "jog_stop" });
        tenues.set(id, liaison); actifs.add(id); signaler(); return;
      }
      tenues.set(id, liaison);
      if (conflit || jogs.length) { signaler(); return; }          // un seul axe à la fois
      envoyer({ type: "jog", axe: params.axe, sens: params.sens, niveau: getNiveau() });
      actifs.add(id);
    } else if (action === "doseur_maintenu") {
      tenues.set(id, liaison);
      if (!verrouille && !dosageTenu()) { envoyer({ type: "doseur", tension_v: getDebit() }); actifs.add(id); }
    } else if (action === "dosage_start") {
      tenues.set(id, liaison);
      if (!verrouille && !dosageTenu()) { envoyer({ type: "doseur", tension_v: getDebit() }); verrouille = true; debutVerrou = horloge(); }
    } else if (action === "dosage_stop") {
      tenues.set(id, liaison);
      if (verrouille) { verrouille = false; envoyer({ type: "doseur_stop" }); }
    } else if (action === "doseur_retrait") {
      tenues.set(id, liaison);
      if (!verrouille && !dosageTenu()) envoyer({ type: "retrait" });
    } else if (action === "debit_plus" || action === "debit_moins") {
      tenues.set(id, liaison);
      if (!verrouille && !dosageTenu()) onDebit && onDebit(action === "debit_plus" ? 1 : -1);   // sans effet pendant un dosage
    } else {
      tenues.set(id, liaison);
      if (action === "niveau_suivant") onNiveauSuivant && onNiveauSuivant();
      else if (action === "pas_suivant") onPasSuivant && onPasSuivant();
    }
    signaler();
  }

  function relacher(id) {
    const liaison = tenues.get(id);
    if (!liaison) return;
    const demarre = actifs.delete(id);
    tenues.delete(id);
    if (liaison.action === "robot_continu" && (demarre || conflit)) {
      envoyer({ type: "jog_stop" });                  // seulement le robot : un dosage verrouillé continue
      if (!jogsTenus().length) conflit = false;
    } else if (liaison.action === "doseur_maintenu" && demarre) {
      envoyer({ type: "doseur_stop" });
    }
    signaler();
  }

  function toutArreter() {
    const quelqueChose = actifs.size > 0 || verrouille || conflit;
    tenues.clear(); actifs.clear();
    verrouille = false; conflit = false;
    if (quelqueChose) envoyer({ type: "stop" });
    signaler();
  }

  return {
    activer(v) {
      const nouveau = !!v;
      if (nouveau === actif) return;               // sans changement : rien (et pas de boucle via onChange)
      actif = nouveau;
      if (!actif) toutArreter();
    },
    // Le serveur peut couper seul un dosage verrouillé (durée maximale, défaut) : on le suit, avec une seconde
    // de grâce après Start pour ne pas prendre un état périmé pour un arrêt.
    synchroniser(doseurActif) {
      if (verrouille && !doseurActif && horloge() - debutVerrou > 1000) { verrouille = false; signaler(); }
    },
    presser, relacher, toutArreter,
    battementNecessaire: () => actifs.size > 0 || verrouille,
    dosageEnCours: () => verrouille || dosageTenu(),
  };
}
