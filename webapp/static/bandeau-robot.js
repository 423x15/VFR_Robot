// Barre du bas des pages Démo / Test : vitesse de tracé modifiable et bouton « retour 0/0/0 ».
(function () {
  const champ = document.getElementById('vitesse-rapide');
  const btn = document.getElementById('btn-origine');
  const statut = document.getElementById('status');

  async function chargerVitesse() {
    try {
      const cfg = await fetch('/api/config').then((r) => r.json());
      champ.value = cfg.vitesse_avance_mm_s;
      document.getElementById('miroir-x').checked = !!cfg.inverser_x;
      document.getElementById('miroir-y').checked = !!cfg.inverser_y;
      if (cfg.calibration) {   // plateau calibré : les miroirs ne servent plus
        for (const id of ['miroir-x', 'miroir-y']) document.getElementById(id).parentElement.style.display = 'none';
      }
    } catch (e) { /* config indisponible */ }
  }

  champ.addEventListener('change', async () => {
    const v = Math.max(1, Math.min(100, parseFloat(champ.value) || 0));
    champ.value = v;
    const res = await fetch('/api/config', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vitesse_avance_mm_s: v }),
    });
    statut.textContent = res.ok ? 'Vitesse de tracé : ' + v + ' mm/s' : 'Vitesse non enregistrée (' + res.status + ')';
  });

  for (const [id, cle] of [['miroir-x', 'inverser_x'], ['miroir-y', 'inverser_y']]) {
    document.getElementById(id).addEventListener('change', async (e) => {
      const res = await fetch('/api/config', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [cle]: e.target.checked }),
      });
      statut.textContent = res.ok ? 'Miroir ' + cle.slice(-1).toUpperCase() + (e.target.checked ? ' activé' : ' désactivé')
                                  : 'Réglage non enregistré (' + res.status + ')';
    });
  }

  btn.addEventListener('click', async () => {
    if (!confirm('Le robot va BOUGER vers 0/0/0 (sortie de pause puis retour). Zone dégagée, main sur l\'arrêt d\'urgence ?')) return;
    btn.disabled = true;
    try {
      const res = await fetch('/robot/retour-origine', { method: 'POST' });
      const corps = await res.json().catch(() => ({}));
      statut.textContent = res.ok ? 'Retour en 0/0/0 en cours…' : 'Retour impossible : ' + (corps.detail || res.status);
    } finally {
      setTimeout(() => { btn.disabled = false; }, 3000);
    }
  });

  chargerVitesse();
})();
