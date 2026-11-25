// Page Pilotage manuel : WebSocket /ws/manuel + clavier (touches.js). Les touches viennent de /api/config.
import { creerClavier } from './touches.js';
import { initEditeur } from './editeur-touches.js';

const el = (id) => document.getElementById(id);
let ws = null;
let touches = [];
let niveauIdx = 0;

function message(texte, erreur = true) {
  el('msg').style.color = erreur ? 'var(--red)' : 'var(--green)';
  el('msg').textContent = texte || '';
}

function envoyer(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

const clavier = creerClavier({
  envoyer,
  getTouches: () => touches,
  getNiveau: () => parseInt(el('niveau').value, 10),
  getPasMm: () => parseFloat(el('pas').value),
  onNiveauSuivant: () => { el('niveau').selectedIndex = (el('niveau').selectedIndex + 1) % 3; },
  onPasSuivant: () => { el('pas').selectedIndex = (el('pas').selectedIndex + 1) % el('pas').options.length; },
  onChange: (tenues) => { el('status').textContent = tenues.length ? 'Commande en cours…' : 'Prêt.'; },
});

function connecterWs() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/manuel');
  ws.onopen = () => { el('etat-liaison').textContent = 'Liaison : connectée'; message(''); };
  ws.onclose = () => {
    el('etat-liaison').textContent = 'Liaison : fermée (le robot et le doseur sont arrêtés) — recharger la page ou reconnecter';
    clavier.toutArreter();
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'erreur') { message(m.msg); return; }
    if (m.type === 'etat') {
      const p = m.position || {};
      el('px').firstChild.textContent = p.x_mm ?? '—';
      el('py').firstChild.textContent = p.y_mm ?? '—';
      el('pz').firstChild.textContent = p.z_mm ?? '—';
      if (m.defaut_doseur) message('⚠ ' + m.defaut_doseur + ' (bouton « Acquitter le défaut doseur »)');
      else if (m.erreur) message(m.erreur);
    }
  };
}

function mettreAJourAutorisation() {
  const ok = el('zone').checked && el('etat-arme').dataset.arme === '1';
  el('clavier').disabled = !ok;
  if (!ok) el('clavier').checked = false;
  clavier.activer(el('clavier').checked);
}

async function lireArmement() {
  try {
    const etat = await fetch('/robot/etat').then((r) => (r.ok ? r.json() : null));
    el('etat-arme').dataset.arme = etat && etat.arme ? '1' : '0';
    el('etat-arme').textContent = !etat ? 'robot non connecté' : etat.arme ? 'armé' : 'non armé';
  } catch (e) { /* serveur indisponible */ }
  mettreAJourAutorisation();
}

function afficherTouches() {
  const t = el('touches');
  t.replaceChildren();
  for (const l of touches) {
    const tr = document.createElement('tr');
    const c1 = document.createElement('td'); const k = document.createElement('kbd'); k.textContent = l.touche; c1.appendChild(k);
    const c2 = document.createElement('td');
    const p = l.params || {};
    c2.textContent = ({
      robot_continu: `Robot ${p.axe}${p.sens > 0 ? '+' : '−'} (continu)`, robot_pas: `Robot ${p.axe}${p.sens > 0 ? '+' : '−'} (un pas)`,
      doseur_maintenu: `Doseur à ${p.tension_v} V tant que tenue`, doseur_retrait: 'Retrait', niveau_suivant: 'Vitesse JOG suivante',
      pas_suivant: 'Pas suivant',
    })[l.action] || l.action;
    tr.append(c1, c2); t.appendChild(tr);
  }
}

function boutonsSouris() {
  const grille = el('grille');
  for (const axe of ['X', 'Y', 'Z']) {
    for (const sens of [-1, 1]) {
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = `${axe}${sens > 0 ? '+' : '−'}`;
      const id = `souris:${axe}${sens}`;
      const liaison = { action: 'robot_continu', params: { axe, sens } };
      b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); clavier.presser(id, liaison); });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => clavier.relacher(id));
      grille.appendChild(b);
    }
  }
}

async function initialiser() {
  const cfg = await fetch('/api/config').then((r) => r.json());
  touches = cfg.touches || [];
  afficherTouches();
  initEditeur({ getTouches: () => touches, setTouches: (t) => { touches = t; afficherTouches(); } });
  boutonsSouris();
  await lireArmement();
  connecterWs();
}

el('zone').addEventListener('change', mettreAJourAutorisation);
el('clavier').addEventListener('change', mettreAJourAutorisation);
el('btn-armer').addEventListener('click', async () => {
  const r = await fetch('/robot/armer', { method: 'POST' });
  message(r.ok ? '' : 'Armement impossible : robot non connecté ? (voir la page Configuration)');
  await lireArmement();
});
el('btn-connecter-sim').addEventListener('click', async () => {
  const json = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sim: true }) };
  await fetch('/robot/connecter', json); await fetch('/doseur/connecter', json);
  await lireArmement();
  if (ws) ws.close();
  connecterWs();
});
el('btn-acquitter').addEventListener('click', async () => {
  const r = await fetch('/doseur/acquitter', { method: 'POST' });
  let c = null; try { c = await r.json(); } catch (e) { /* pas de JSON */ }
  message(r.ok ? 'Défaut acquitté.' : ((c && c.detail) || 'Acquittement impossible'), !r.ok);
});
el('btn-arret').addEventListener('click', async () => {
  envoyer({ type: 'stop' }); clavier.toutArreter();
  await fetch('/api/stop', { method: 'POST' });
  el('status').textContent = "Arrêt d'urgence envoyé.";
});
initialiser();
