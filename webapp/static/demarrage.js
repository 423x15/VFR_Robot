// Page de démarrage : check-list dont l'état vient du serveur (GET /robot/preparation).
const ICONES = { ok: '✅', ko: '❌', en_cours: '⏳', attente: '⚪' };
// Actions qui font bouger le robot : bloquées tant que la case sécurité n'est pas cochée.
const ACTIONS_MOUVEMENT = new Set(['initialiser', 'armer', 'annuler']);

const el = (id) => document.getElementById(id);
const stockage = {
  lire(cle, defaut) { try { const v = localStorage.getItem(cle); return v === null ? defaut : v; } catch (e) { return defaut; } },
  ecrire(cle, val) { try { localStorage.setItem(cle, val); } catch (e) { /* navigation privée */ } },
};

let derniere = null;      // dernière réponse de /robot/preparation
let occupe = false;       // une action est en cours : on met en pause le rafraîchissement automatique

function ip() { return el('ip-robot').value.trim(); }
function simulation() { return el('sim').checked; }

function parametres() {
  const q = new URLSearchParams();
  if (ip()) q.set('ip', ip());
  if (simulation()) q.set('sim', 'true');
  return q.toString();
}

async function appeler(url, options) {
  const res = await fetch(url, options);
  let corps = null;
  try { corps = await res.json(); } catch (e) { /* pas de JSON */ }
  if (!res.ok) throw new Error((corps && corps.detail) || ('Erreur ' + res.status));
  return corps;
}

function message(texte, erreur = true) {
  const m = el('msg');
  m.style.color = erreur ? 'var(--red)' : 'var(--green)';
  m.textContent = texte || '';
}

// ------------------------------------------------------------------ actions des boutons
const ACTIONS = {
  reseau: async () => {},
  recontrole: async () => {},
  ping: () => appeler('/robot/ping?' + parametres(), { method: 'POST' }),
  connecter: () => appeler('/robot/connecter', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(simulation() ? { sim: true } : { ip: ip() || null }),
  }),
  initialiser: () => appeler('/robot/initialiser', { method: 'POST' }),
  annuler: () => appeler('/robot/annuler', { method: 'POST' }),
  armer: () => appeler('/robot/armer', { method: 'POST' }),
  desarmer: () => appeler('/robot/desarmer', { method: 'POST' }),
  doseur: () => {
    const port = el('port-doseur') ? el('port-doseur').value : '';
    return appeler('/doseur/connecter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(port === '' ? { sim: true } : { port }),
    });
  },
};

async function lancer(action, bouton) {
  message('');
  occupe = true;
  bouton.disabled = true;
  const ancien = bouton.textContent;
  bouton.textContent = '…';
  try {
    await ACTIONS[action]();
  } catch (e) {
    message(e.message);
  } finally {
    bouton.textContent = ancien;
    occupe = false;
    await rafraichir();
  }
}

// ------------------------------------------------------------------ affichage
async function remplirPorts(select) {
  try {
    const { ports } = await appeler('/doseur/ports');
    select.innerHTML = '';
    const sim = document.createElement('option');
    sim.value = ''; sim.textContent = 'Simulation (sans doseur)';
    select.appendChild(sim);
    for (const p of ports) {
      const o = document.createElement('option');
      o.value = p.port; o.textContent = p.port + (p.description ? ' — ' + p.description : '');
      select.appendChild(o);
    }
    const memo = stockage.lire('port-doseur', '');
    if ([...select.options].some((o) => o.value === memo)) select.value = memo;
  } catch (e) { /* liste indisponible : reste sur « simulation » */ }
}

function carteEtape(etape, index) {
  const div = document.createElement('div');
  div.className = 'etape ' + etape.etat;
  const h = document.createElement('h3');
  h.textContent = ICONES[etape.etat] + ' ' + (index + 1) + '. ' + etape.titre;
  div.appendChild(h);
  const d = document.createElement('div');
  d.className = 'detail';
  d.textContent = etape.detail;
  div.appendChild(d);

  if (etape.action) {
    const ligne = document.createElement('div');
    ligne.className = 'ligne-action';
    if (etape.action === 'doseur') {
      const sel = document.createElement('select');
      sel.className = 'input'; sel.id = 'port-doseur'; sel.style.maxWidth = '280px';
      sel.addEventListener('change', () => stockage.ecrire('port-doseur', sel.value));
      remplirPorts(sel);
      ligne.appendChild(sel);
    }
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = etape.libelle || 'Lancer';
    b.dataset.action = etape.action;
    if (ACTIONS_MOUVEMENT.has(etape.action) && !el('securite').checked) b.disabled = true;
    b.addEventListener('click', () => lancer(etape.action, b));
    ligne.appendChild(b);
    div.appendChild(ligne);
  }
  return div;
}

let signature = '';
function afficher(prep) {
  derniere = prep;
  // On ne reconstruit les cartes que si quelque chose a changé : sinon la liste déroulante
  // du port doseur (en cours de choix) serait réinitialisée toutes les 2,5 s.
  const sig = JSON.stringify(prep.etapes) + '|' + el('securite').checked;
  if (sig !== signature) {
    signature = sig;
    const conteneur = el('etapes');
    conteneur.innerHTML = '';
    prep.etapes.forEach((e, i) => conteneur.appendChild(carteEtape(e, i)));
  }
  if (!el('ip-robot').value) el('ip-robot').value = prep.ip;

  const manuel = el('manuel').checked;
  el('etape-manuelle').className = 'etape ' + (manuel ? 'ok' : 'attente');
  const ok = prep.etapes.filter((e) => e.etat === 'ok').length;
  const total = prep.etapes.length;
  const b = el('bandeau');
  if (prep.pret && manuel) {
    b.className = 'bandeau pret';
    b.innerHTML = '';
    const t = document.createElement('div');
    t.textContent = '✅ Tout est prêt — vous pouvez passer à la suite.';
    b.appendChild(t);
    const liens = document.createElement('div');
    liens.className = 'liens';
    for (const [href, nom] of [['/demo.html', '✏ Démo'], ['/test.html', '⚗ Test'], ['/setup.html', '⚙ Setup']]) {
      const a = document.createElement('a'); a.href = href; a.textContent = nom; liens.appendChild(a);
    }
    b.appendChild(liens);
  } else {
    b.className = 'bandeau pas-pret';
    b.textContent = manuel
      ? `${ok} / ${total} étapes validées — continuez la liste ci-dessous.`
      : `${ok} / ${total} étapes validées — commencez par l'étape 0 (préparation à la main), puis cochez « C'est fait ».`;
  }
  el('status').textContent = prep.pret ? 'Prêt.' : `${ok}/${total} étapes OK.`;
}

async function rafraichir() {
  try {
    afficher(await appeler('/robot/preparation?' + parametres()));
  } catch (e) {
    message(e.message);
  }
}

// ------------------------------------------------------------------ démarrage
el('manuel').checked = stockage.lire('demarrage-manuel', '0') === '1';
el('sim').checked = stockage.lire('demarrage-sim', '0') === '1';
el('ip-robot').value = stockage.lire('demarrage-ip', '');
el('manuel').addEventListener('change', () => { stockage.ecrire('demarrage-manuel', el('manuel').checked ? '1' : '0'); rafraichir(); });
el('sim').addEventListener('change', () => { stockage.ecrire('demarrage-sim', el('sim').checked ? '1' : '0'); rafraichir(); });
el('ip-robot').addEventListener('change', () => { stockage.ecrire('demarrage-ip', ip()); rafraichir(); });
el('securite').addEventListener('change', () => {
  signature = '';
  document.querySelectorAll('button[data-action]').forEach((b) => {
    if (ACTIONS_MOUVEMENT.has(b.dataset.action)) b.disabled = !el('securite').checked;
  });
});
el('btn-arret').addEventListener('click', async () => {
  try { await fetch('/api/stop', { method: 'POST' }); } catch (e) { /* ignore */ }
  try { await fetch('/robot/arret', { method: 'POST' }); } catch (e) { /* ignore */ }
  el('status').textContent = 'Arrêt envoyé.';
});

rafraichir();
setInterval(() => { if (!occupe) rafraichir(); }, 2500);
