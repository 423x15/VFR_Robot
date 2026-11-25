import { CanvasVFR } from './canvas.js';
import { EditeurDebit, lireTensions, genDebitPerso } from './debit.js';

const canvasEl = document.getElementById('canvas');
const wrap = document.getElementById('canvas-wrap');
canvasEl.width  = wrap.clientWidth;
canvasEl.height = wrap.clientHeight;

// plateau calibré : le canvas prend les dimensions réelles (mm) du plateau, sinon 400 × 400
const _cfgPlateau = await fetch('/api/config').then((r) => r.json()).catch(() => ({}));
const _cal = _cfgPlateau.calibration;
const canvas = new CanvasVFR(canvasEl, _cal ? _cal.largeur_mm : 400, _cal ? _cal.profondeur_mm : 400);
canvas.startDraw();

const _editeurDebit = new EditeurDebit(
  document.getElementById('debit-draw'),
  {
    plusBtn:  document.getElementById('debit-plus'),
    moinsBtn: document.getElementById('debit-moins'),
    infoEl:   document.getElementById('debit-info'),
    valInput: document.getElementById('debit-val'),
    onChange: (nodes, sel) => {
      const pts = canvas.getPoints();
      if (pts.length < 2) return;
      if (document.getElementById('debit-profil').value === 'perso') {
        canvas.setDebitProfile(genDebitPerso(nodes, pts.length), nodes, sel ?? -1);
      }
    },
  },
);

// ------------------------------------------------------------------ panel débit

const debitPanel = document.getElementById('debit-panel');
const btnDebit   = document.getElementById('btn-debit');

btnDebit.addEventListener('click', () => {
  const open = debitPanel.style.display !== 'none';
  debitPanel.style.display = open ? 'none' : 'block';
  btnDebit.style.color = open ? '' : 'var(--green)';
});

document.getElementById('debit-profil').addEventListener('change', (e) => {
  document.querySelectorAll('#debit-panel .params-block[data-debit]').forEach(b => b.classList.remove('active'));
  const bloc = document.querySelector(`#debit-panel .params-block[data-debit="${e.target.value}"]`);
  if (bloc) bloc.classList.add('active');
  const pts = canvas.getPoints();
  if (pts.length > 1) {
    const profil = e.target.value;
    const tensions = lireTensions(pts.length, _editeurDebit);
    canvas.setDebitProfile(
      tensions,
      profil !== 'aucun' ? _editeurDebit.getNodes() : null,
      _editeurDebit.selectedIndex ?? -1,
    );
  }
});

// ------------------------------------------------------------------ UI

const status    = document.getElementById('status');
const btnLancer = document.getElementById('btn-lancer');
let es = null;

document.getElementById('btn-effacer').addEventListener('click', () => {
  canvas.clear();
  canvas.startDraw();
  status.textContent = 'Dessinez un cordon.';
});

btnLancer.addEventListener('click', async () => {
  const points = canvas.getPoints();
  if (points.length < 2) { status.textContent = 'Tracé trop court.'; return; }

  canvas.stopDraw();
  btnLancer.disabled = true;
  status.textContent = 'Exécution en cours…';

  const tensions = lireTensions(points.length, _editeurDebit);
  const body = { points };
  if (tensions) body.tensions = tensions;

  const res = await fetch('/api/trajectoire', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    status.textContent = 'Erreur : ' + (err.detail || res.status);
    btnLancer.disabled = false;
    canvas.startDraw();
    return;
  }

  es = new EventSource('/api/events');
  es.onmessage = (e) => {
    const data = JSON.parse(e.data);
    if (data.type === 'pos') {
      canvas.markPosition(data.x, data.y);
      status.textContent = 'Robot en cours de tracé…';
    } else if (data.type === 'fin') {
      status.textContent = 'Cordon terminé ✓';
      es.close(); es = null;
      btnLancer.disabled = false;
    } else if (data.type === 'erreur') {
      status.textContent = 'Erreur : ' + data.msg;
      es.close(); es = null;
      btnLancer.disabled = false;
    }
  };
  es.onerror = () => {
    status.textContent = 'Connexion SSE perdue.';
    es.close(); es = null;
    btnLancer.disabled = false;
  };
});

document.getElementById('btn-arret').addEventListener('click', async () => {
  await fetch('/api/stop', { method: 'POST' });
  if (es) { es.close(); es = null; }
  btnLancer.disabled = false;
  canvas.stopDraw();
  status.textContent = "Arrêt d'urgence.";
});
