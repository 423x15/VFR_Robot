// Page Calibration : relève Z et trois coins avec le pilotage manuel (manuel.js), puis POST /api/calibration.
const el = (id) => document.getElementById(id);
const coins = {};

function resultat(texte, erreur = false) {
  el('resultat').style.color = erreur ? 'var(--red)' : 'var(--green)';
  el('resultat').textContent = texte || '';
}

async function appeler(url, options) {
  const res = await fetch(url, options);
  let corps = null;
  try { corps = await res.json(); } catch (e) { /* pas de JSON */ }
  if (!res.ok) throw new Error((corps && corps.detail) || ('Erreur ' + res.status));
  return corps;
}

async function lirePosition() {
  const p = await appeler('/api/robot/position');
  if (p.erreur) throw new Error('lecture de la position : ' + p.erreur);
  if (p.x_mm === undefined) throw new Error('position illisible');
  return p;
}

function afficherCalibration(c) {
  if (!c) { resultat('Aucune calibration enregistrée (ancien comportement : miroirs X/Y).'); return; }
  resultat(`Calibration active : plateau ${c.largeur_mm.toFixed(1)} × ${c.profondeur_mm.toFixed(1)} mm (${c.date}).`);
}

for (const nom of ['arriere_gauche', 'arriere_droit', 'avant_gauche']) {
  el('btn-coin-' + nom.replace('_', '-')).addEventListener('click', async () => {
    try {
      const p = await lirePosition();
      coins[nom] = [p.x_mm, p.y_mm];
      el('val-' + nom).textContent = `X=${p.x_mm} Y=${p.y_mm}`;
      resultat('');
    } catch (e) { resultat(e.message, true); }
  });
}

el('btn-z').addEventListener('click', async () => {
  try {
    const p = await lirePosition();
    await appeler('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
                                   body: JSON.stringify({ z_depot_mm: p.z_mm }) });
    el('val-z').textContent = `Z dépôt enregistré : ${p.z_mm} mm`;
  } catch (e) { resultat(e.message, true); }
});

el('btn-appliquer').addEventListener('click', async () => {
  try {
    const c = await appeler('/api/calibration', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                                                  body: JSON.stringify({ coins }) });
    afficherCalibration(c);
  } catch (e) { resultat(e.message, true); }
});

el('btn-supprimer').addEventListener('click', async () => {
  try { await appeler('/api/calibration', { method: 'DELETE' }); afficherCalibration(null); }
  catch (e) { resultat(e.message, true); }
});

el('btn-essai-l').addEventListener('click', async () => {
  try {
    const cfg = await appeler('/api/config');
    const c = cfg.calibration;
    if (!c) throw new Error("appliquer d'abord une calibration");
    if (c.largeur_mm < 45 || c.profondeur_mm < 75) throw new Error('plateau trop petit pour le « L » (45 × 75 mm minimum)');
    const ok = window.confirm(`Essai en « L » à blanc, 10 mm/s, sans dosage.\nLe robot ira à Z = ${cfg.z_depot_mm} mm (hauteur de dépôt). ` +
      `Zone dégagée, main sur l'arrêt d'urgence ?`);
    if (!ok) return;
    await appeler('/api/trajectoire', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points: [[10, 10], [10, 70], [40, 70]], sans_dosage: true, vitesse_mm_s: 10 }) });
    resultat("« L » lancé : long côté le long de l'axe avant-arrière (de l'arrière vers l'avant), puis court côté vers la droite.", false);
  } catch (e) { resultat(e.message, true); }
});

appeler('/api/calibration').then((r) => afficherCalibration(r.calibration)).catch(() => {});
