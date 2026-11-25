// Page Configuration : connexion et tests de connexion robot / doseur (lectures seules).
const el = (id) => document.getElementById(id);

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

function afficher(titre, rep) {
  const bloc = document.createElement('div');
  const h = document.createElement('div');
  h.style.cssText = 'font-weight:600;margin-top:10px';
  h.textContent = titre;
  bloc.appendChild(h);
  for (const r of rep.resultats) {
    const ligne = document.createElement('div');
    ligne.className = 'res';
    const icone = document.createElement('span');
    icone.textContent = r.etat === 'ok' ? '✅' : '❌';
    const corps = document.createElement('div');
    const t = document.createElement('div');
    t.textContent = `${r.titre} — ${r.detail}`;
    corps.appendChild(t);
    if (r.etat !== 'ok' && r.aide) {
      const a = document.createElement('div');
      a.className = 'aide';
      a.textContent = 'À vérifier : ' + r.aide;
      corps.appendChild(a);
    }
    ligne.append(icone, corps);
    bloc.appendChild(ligne);
  }
  el('resultats').appendChild(bloc);
}

async function tester(quoi) {
  const url = quoi === 'robot' ? '/api/diagnostic/robot' : '/api/diagnostic/doseur';
  try {
    afficher(quoi === 'robot' ? 'Robot' : 'Doseur', await appeler(url, { method: 'POST' }));
  } catch (e) {
    message(`${quoi === 'robot' ? 'Robot' : 'Doseur'} : ${e.message} — voir « Connecter » ou la check-list de démarrage.`);
  }
}

async function connecter() {
  const sim = el('sim').checked;
  const json = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
  try {
    await appeler('/robot/connecter', { ...json, body: JSON.stringify({ sim }) });
    message('Robot connecté.', false);
  } catch (e) { message('Robot : ' + e.message); }
  try {
    if (sim) await appeler('/doseur/connecter', { ...json, body: JSON.stringify({ sim: true }) });
    else {
      const { ports } = await appeler('/doseur/ports');
      if (!ports.length) throw new Error('aucun port série détecté (adaptateur RS485 branché ?)');
      await appeler('/doseur/connecter', { ...json, body: JSON.stringify({ port: ports[0].port }) });
    }
  } catch (e) { message(el('msg').textContent + ' Doseur : ' + e.message); }
}

el('btn-connecter').addEventListener('click', connecter);
el('btn-robot').addEventListener('click', () => { el('resultats').replaceChildren(); message(''); tester('robot'); });
el('btn-doseur').addEventListener('click', () => { el('resultats').replaceChildren(); message(''); tester('doseur'); });
el('btn-tout').addEventListener('click', async () => {
  el('resultats').replaceChildren(); message('');
  await tester('robot'); await tester('doseur');
});
el('btn-arret').addEventListener('click', async () => {
  await fetch('/api/stop', { method: 'POST' });
  el('status').textContent = "Arrêt d'urgence envoyé.";
});
