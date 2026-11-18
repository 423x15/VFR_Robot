async function charger() {
  const cfg = await fetch('/api/config').then(r => r.json());
  document.getElementById('z_depot_mm').value = cfg.z_depot_mm ?? '';
  document.getElementById('vitesse_avance_mm_s').value = cfg.vitesse_avance_mm_s ?? '';
  document.getElementById('vitesse_approche_mm_s').value = cfg.vitesse_approche_mm_s ?? '';
  const lim = cfg.limites || {};
  document.getElementById('x_min').value = lim.x_min ?? 0;
  document.getElementById('x_max').value = lim.x_max ?? 400;
  document.getElementById('y_min').value = lim.y_min ?? 0;
  document.getElementById('y_max').value = lim.y_max ?? 400;
  document.getElementById('simplification_tolerance_mm').value = cfg.simplification_tolerance_mm ?? '';
  const mat = cfg.materiau || {};
  document.getElementById('nom').value = mat.nom ?? '';
  document.getElementById('viscosite_mPas').value = mat.viscosite_mPas ?? '';
  document.getElementById('densite_g_cm3').value = mat.densite_g_cm3 ?? '';
  document.getElementById('tension_debit_V').value = mat.tension_debit_V ?? '';
  document.getElementById('duree_retrait_s').value = mat.duree_retrait_s ?? '';
  document.getElementById('pause_avant_retrait_s').value = mat.pause_avant_retrait_s ?? '';
}

function valNum(id) { return parseFloat(document.getElementById(id).value); }
function valStr(id) { return document.getElementById(id).value.trim(); }

document.getElementById('btn-save').addEventListener('click', async () => {
  const body = {
    z_depot_mm: valNum('z_depot_mm'),
    vitesse_avance_mm_s: valNum('vitesse_avance_mm_s'),
    vitesse_approche_mm_s: valNum('vitesse_approche_mm_s'),
    simplification_tolerance_mm: valNum('simplification_tolerance_mm'),
    limites: {
      x_min: valNum('x_min'),
      x_max: valNum('x_max'),
      y_min: valNum('y_min'),
      y_max: valNum('y_max'),
    },
    materiau: {
      nom: valStr('nom'),
      viscosite_mPas: valNum('viscosite_mPas'),
      densite_g_cm3: valNum('densite_g_cm3'),
      tension_debit_V: valNum('tension_debit_V'),
      duree_retrait_s: valNum('duree_retrait_s'),
      pause_avant_retrait_s: valNum('pause_avant_retrait_s'),
    },
  };
  const res = await fetch('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const msg = document.getElementById('msg');
  if (res.ok) {
    msg.style.color = 'var(--green)';
    msg.textContent = 'Enregistré ✓';
  } else {
    msg.style.color = 'var(--red)';
    msg.textContent = 'Erreur ' + res.status;
  }
});

document.getElementById('btn-lire-z').addEventListener('click', async () => {
  const zMsg = document.getElementById('z-msg');
  zMsg.textContent = 'Lecture…';
  try {
    const r = await fetch('/api/robot/position');
    if (!r.ok) { zMsg.textContent = 'Erreur ' + r.status; return; }
    const d = await r.json();
    if (d.erreur) { zMsg.textContent = 'Erreur robot : ' + d.erreur; return; }
    if (d.z_mm === undefined) { zMsg.textContent = 'Position illisible (réponse brute : ' + d.raw + ')'; return; }
    document.getElementById('z_depot_mm').value = d.z_mm;
    zMsg.textContent = `Z capturé : ${d.z_mm} mm (X=${d.x_mm} Y=${d.y_mm})`;
  } catch (e) {
    zMsg.textContent = 'Erreur réseau : ' + e.message;
  }
});

document.getElementById('btn-reset').addEventListener('click', () => location.reload());

document.getElementById('btn-arret').addEventListener('click', async () => {
  await fetch('/api/stop', { method: 'POST' });
});

charger();
