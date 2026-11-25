// Clavier du pilotage manuel : transforme appuis/relâchements de touches (ou de boutons souris) en messages
// WebSocket, avec les règles de sécurité : rien ne dure sans battement, tout s'arrête si la fenêtre perd le
// focus / est masquée / la liaison tombe, deux directions opposées sur le même axe = arrêt.
//
//   const clavier = creerClavier({ envoyer, getTouches, getNiveau, getPasMm, onNiveauSuivant, onPasSuivant, onChange });
//   clavier.activer(true|false)   // « clavier actif » (cases de sécurité cochées)
//   clavier.presser(id, liaison) / clavier.relacher(id)   // pour les boutons souris (id libre, ex. "souris:X+")
//   clavier.toutArreter()         // à appeler aussi quand la liaison WebSocket tombe

export const TOUCHE_RESERVEE = 'Escape';   // arrêt d'urgence : jamais réassignable

export function creerClavier({ envoyer, getTouches, getNiveau, getPasMm, onNiveauSuivant, onPasSuivant, onChange }) {
  const tenues = new Map();     // id -> liaison {action, params} actuellement maintenue (touche ou bouton)
  let actif = false;
  let conflit = false;          // deux directions opposées ont été demandées : plus rien tant que tout n'est pas relâché

  const signaler = () => onChange && onChange([...tenues.values()]);
  const robotTenues = () => [...tenues.values()].filter((l) => l.action === 'robot_continu');

  function presser(id, liaison, pasAPas = false) {
    if (!actif || tenues.has(id)) return;
    const { action, params = {} } = liaison;
    if (action === 'robot_continu' && pasAPas) {
      envoyer({ type: 'pas', axe: params.axe, sens: params.sens, pas_mm: getPasMm() });
      return;
    }
    if (action === 'robot_pas') {
      envoyer({ type: 'pas', axe: params.axe, sens: params.sens, pas_mm: getPasMm() });
    } else if (action === 'robot_continu') {
      const deja = robotTenues();
      const oppose = deja.some((l) => l.params.axe === params.axe && l.params.sens === -params.sens);
      if (oppose) {                                   // ← et → ensemble : on arrête, on n'avance pas
        conflit = true;
        envoyer({ type: 'stop' });
        tenues.set(id, liaison);
        signaler();
        return;
      }
      if (conflit || deja.length) { tenues.set(id, liaison); signaler(); return; }   // un seul axe à la fois
      envoyer({ type: 'jog', axe: params.axe, sens: params.sens, niveau: getNiveau() });
    } else if (action === 'doseur_maintenu') {
      envoyer({ type: 'doseur', tension_v: params.tension_v });
    } else if (action === 'doseur_retrait') {
      envoyer({ type: 'retrait' });
    } else if (action === 'niveau_suivant') {
      onNiveauSuivant && onNiveauSuivant();
    } else if (action === 'pas_suivant') {
      onPasSuivant && onPasSuivant();
    }
    tenues.set(id, liaison);
    signaler();
  }

  function relacher(id) {
    const liaison = tenues.get(id);
    if (!liaison) return;
    tenues.delete(id);
    if (liaison.action === 'robot_continu') {
      envoyer({ type: 'stop' });
      if (!robotTenues().length) conflit = false;
    } else if (liaison.action === 'doseur_maintenu') {
      envoyer({ type: 'doseur_stop' });
    }
    signaler();
  }

  function toutArreter() {
    if (tenues.size) envoyer({ type: 'stop' });
    tenues.clear();
    conflit = false;
    signaler();
  }

  const saisie = (e) => ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target.tagName || '').toUpperCase());

  window.addEventListener('keydown', (e) => {
    if (e.code === TOUCHE_RESERVEE) { envoyer({ type: 'stop' }); toutArreter(); return; }
    if (!actif || e.repeat || saisie(e)) return;
    const liaison = getTouches().find((t) => t.touche === e.code);
    if (!liaison) return;
    e.preventDefault();
    presser(e.code, liaison, e.shiftKey);
  });
  window.addEventListener('keyup', (e) => relacher(e.code));
  window.addEventListener('blur', toutArreter);
  window.addEventListener('pagehide', toutArreter);
  document.addEventListener('visibilitychange', () => { if (document.hidden) toutArreter(); });

  // Battement : tant qu'une touche d'action est tenue, le serveur sait que le navigateur est vivant.
  setInterval(() => { if (tenues.size) envoyer({ type: 'battement' }); }, 50);

  return {
    activer(v) { actif = !!v; if (!actif) toutArreter(); },
    presser, relacher, toutArreter,
  };
}
