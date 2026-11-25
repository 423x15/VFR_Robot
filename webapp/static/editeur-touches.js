// Éditeur des touches du pilotage manuel (panneau « Modifier les touches » de manuel.html).
// Enregistre via PUT /api/config {touches}. Échap est réservée à l'arrêt et refusée.
const ACTIONS = {
  robot_continu: 'Robot : déplacement continu',
  robot_pas: 'Robot : un pas',
  doseur_maintenu: 'Doseur tant que la touche est tenue',
  doseur_retrait: 'Doseur : retrait',
  niveau_suivant: 'Vitesse JOG suivante',
  pas_suivant: 'Pas suivant',
};

export function initEditeur({ getTouches, setTouches }) {
  const table = document.getElementById('editeur-table');
  if (!table) return;                                   // page sans éditeur (ex. calibration)
  const msg = (t, erreur = true) => {
    const m = document.getElementById('msg-touches');
    m.style.color = erreur ? 'var(--red)' : 'var(--green)';
    m.textContent = t || '';
  };
  let brouillon = [];
  let capture = null;                                   // index de la ligne en attente d'une touche

  function liste(valeurs, courant, onChange) {
    const s = document.createElement('select');
    s.className = 'input';
    for (const [v, t] of valeurs) {
      const o = document.createElement('option');
      o.value = v; o.textContent = t; o.selected = String(v) === String(courant);
      s.appendChild(o);
    }
    s.addEventListener('change', () => onChange(s.value));
    return s;
  }

  function dessiner() {
    table.replaceChildren();
    brouillon.forEach((l, i) => {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td');
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = capture === i ? 'Appuyez sur une touche…' : l.touche;
      b.addEventListener('click', () => { capture = i; dessiner(); });
      c1.appendChild(b);
      const c2 = document.createElement('td');
      c2.appendChild(liste(Object.entries(ACTIONS), l.action, (v) => {
        l.action = v;
        l.params = v.startsWith('robot_') ? { axe: 'X', sens: 1 } : v === 'doseur_maintenu' ? { tension_v: 6 } : {};
        dessiner();
      }));
      const c3 = document.createElement('td');
      if (l.action.startsWith('robot_')) {
        c3.appendChild(liste([['X', 'X'], ['Y', 'Y'], ['Z', 'Z']], l.params.axe, (v) => { l.params.axe = v; }));
        c3.appendChild(liste([[1, '+'], [-1, '−']], l.params.sens, (v) => { l.params.sens = parseInt(v, 10); }));
      } else if (l.action === 'doseur_maintenu') {
        const n = document.createElement('input');
        n.type = 'number'; n.min = 0; n.max = 10; n.step = 0.1; n.className = 'input'; n.value = l.params.tension_v;
        n.addEventListener('change', () => { l.params.tension_v = parseFloat(n.value); });
        c3.append(n, ' V');
      }
      const c4 = document.createElement('td');
      const x = document.createElement('button');
      x.className = 'btn'; x.textContent = '✕';
      x.addEventListener('click', () => { brouillon.splice(i, 1); dessiner(); });
      c4.appendChild(x);
      tr.append(c1, c2, c3, c4);
      table.appendChild(tr);
    });
  }

  // capture d'une touche (phase de capture : le clavier du pilotage ne la voit pas)
  window.addEventListener('keydown', (e) => {
    if (capture === null) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') { msg("La touche Échap est réservée à l'arrêt d'urgence."); capture = null; dessiner(); return; }
    brouillon[capture].touche = e.code;
    capture = null; msg(''); dessiner();
  }, true);

  document.getElementById('editeur').addEventListener('toggle', () => {
    if (document.getElementById('editeur').open) { brouillon = JSON.parse(JSON.stringify(getTouches())); dessiner(); }
  });
  document.getElementById('btn-ajouter-touche').addEventListener('click', () => {
    brouillon.push({ touche: 'KeyA', action: 'doseur_retrait', params: {} }); dessiner();
  });
  document.getElementById('btn-defaut-touches').addEventListener('click', async () => {
    const r = await fetch('/api/touches/defaut').then((x) => x.json());
    brouillon = r.touches; dessiner(); msg('Défauts chargés : cliquer sur Enregistrer pour les appliquer.', false);
  });
  document.getElementById('btn-enregistrer-touches').addEventListener('click', async () => {
    const res = await fetch('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
                                             body: JSON.stringify({ touches: brouillon }) });
    if (!res.ok) {
      let detail = 'Erreur ' + res.status;
      try { const c = await res.json(); detail = Array.isArray(c.detail) ? c.detail.map((d) => d.msg.replace(/^Value error, /, '')).join(' ; ') : c.detail; } catch (e) { /* pas de JSON */ }
      msg(detail); return;
    }
    setTouches(JSON.parse(JSON.stringify(brouillon)));
    msg('Touches enregistrées.', false);
  });
}
