import { CanvasVFR } from './canvas.js';

const canvasEl = document.getElementById('canvas');
const wrap = document.getElementById('canvas-wrap');
canvasEl.width  = wrap.clientWidth;
canvasEl.height = wrap.clientHeight;

const canvas = new CanvasVFR(canvasEl, 400, 400);
canvas.startDraw();

const status = document.getElementById('status');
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

  const res = await fetch('/api/trajectoire', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ points }),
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
    if (data.type === 'point') {
      canvas.markProgress(data.index);
      status.textContent = `Point ${data.index + 1}`;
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
