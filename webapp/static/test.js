import { CanvasVFR } from './canvas.js';

// ------------------------------------------------------------------ générateurs JS (miroir Python)

function genLigne(longueur, angle, x0, y0, pas = 1) {
  const rad = angle * Math.PI / 180;
  const dx = Math.cos(rad) * pas;
  const dy = Math.sin(rad) * pas;
  const n = Math.max(2, Math.round(longueur / pas) + 1);
  const pts = [];
  for (let i = 0; i < n; i++) pts.push([x0 + i * dx, y0 + i * dy]);
  return pts;
}

function genRectangle(largeur, hauteur, x0, y0, pas = 1) {
  const coins = [
    [x0, y0], [x0 + largeur, y0],
    [x0 + largeur, y0 + hauteur], [x0, y0 + hauteur], [x0, y0],
  ];
  const pts = [];
  for (let i = 0; i < coins.length - 1; i++) {
    const [ax, ay] = coins[i];
    const [bx, by] = coins[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const angle = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
    const seg = genLigne(len, angle, ax, ay, pas);
    pts.push(...seg.slice(0, -1));
  }
  pts.push(coins[0]);
  return pts;
}

function genCercle(cx, cy, rayon, pas = 1) {
  const perim = 2 * Math.PI * rayon;
  const n = Math.max(8, Math.round(perim / pas));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = 2 * Math.PI * i / n;
    pts.push([cx + rayon * Math.cos(a), cy + rayon * Math.sin(a)]);
  }
  return pts;
}

function genSpirale(cx, cy, rMin, rMax, pasRad, pas = 1) {
  const pts = [];
  let r = rMin, theta = 0;
  const dr = (rMax - rMin) * pasRad / (2 * Math.PI);
  while (r <= rMax && pts.length < 10000) {
    pts.push([cx + r * Math.cos(theta), cy + r * Math.sin(theta)]);
    theta += pasRad;
    r += dr;
  }
  return pts;
}

function genSinusoide(longueur, amplitude, freq, x0, y0, pas = 1) {
  const n = Math.max(2, Math.round(longueur / pas) + 1);
  const pts = [];
  for (let i = 0; i < n; i++) {
    pts.push([
      x0 + i * pas,
      y0 + amplitude * Math.sin(2 * Math.PI * freq * i * pas),
    ]);
  }
  return pts;
}

// ------------------------------------------------------------------ générateurs de débit

function genDebitConstant(val, n) {
  return Array(n).fill(val);
}

function genDebitRampe(debut, fin, n) {
  if (n <= 1) return [debut];
  return Array.from({ length: n }, (_, i) => debut + (fin - debut) * i / (n - 1));
}

function genDebitSinus(moy, amp, freq, n) {
  return Array.from({ length: n }, (_, i) => moy + amp * Math.sin(2 * Math.PI * freq * i));
}

function lireTensions(n) {
  const v = id => parseFloat(document.getElementById(id).value);
  const profil = document.getElementById('debit-profil').value;
  if (profil === 'constant') return genDebitConstant(v('d_cst'), n);
  if (profil === 'rampe')    return genDebitRampe(v('d_debut'), v('d_fin'), n);
  if (profil === 'sinus')    return genDebitSinus(v('d_moy'), v('d_amp'), v('d_freq'), n);
  return null;
}

function afficherDebitChart(tensions) {
  const chart = document.getElementById('debit-chart');
  if (!tensions || tensions.length === 0) { chart.style.display = 'none'; return; }
  chart.style.display = 'block';
  const ctx = chart.getContext('2d');
  const W = chart.width, H = chart.height;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#2ecc71';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const n = tensions.length;
  tensions.forEach((t, i) => {
    const x = n > 1 ? (i / (n - 1)) * (W - 4) + 2 : W / 2;
    const y = H - 4 - Math.max(0, Math.min(1, t / 10)) * (H - 8);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function lireParams() {
  const v = id => parseFloat(document.getElementById(id).value);
  const forme = document.getElementById('forme').value;
  if (forme === 'ligne')     return genLigne(v('l_longueur'), v('l_angle'), v('l_x0'), v('l_y0'));
  if (forme === 'rectangle') return genRectangle(v('r_larg'), v('r_haut'), v('r_x0'), v('r_y0'));
  if (forme === 'cercle')    return genCercle(v('c_cx'), v('c_cy'), v('c_r'));
  if (forme === 'spirale')   return genSpirale(v('sp_cx'), v('sp_cy'), v('sp_rmin'), v('sp_rmax'), v('sp_pasrad'));
  if (forme === 'sinusoide') return genSinusoide(v('s_long'), v('s_amp'), v('s_freq'), v('s_x0'), v('s_y0'));
  return [];
}

// ------------------------------------------------------------------ canvas

const canvasEl = document.getElementById('canvas');
const wrap = document.getElementById('canvas-wrap');
canvasEl.width  = wrap.clientWidth;
canvasEl.height = wrap.clientHeight;

const canvas = new CanvasVFR(canvasEl, 400, 400);

// ------------------------------------------------------------------ UI

const status = document.getElementById('status');
const btnLancer = document.getElementById('btn-lancer');
let currentPoints = [];
let currentTensions = null;
let es = null;

document.getElementById('forme').addEventListener('change', (e) => {
  document.querySelectorAll('.params-block[data-forme]').forEach(b => b.classList.remove('active'));
  const bloc = document.querySelector(`.params-block[data-forme="${e.target.value}"]`);
  if (bloc) bloc.classList.add('active');
});

document.getElementById('debit-profil').addEventListener('change', (e) => {
  document.querySelectorAll('.params-block[data-debit]').forEach(b => b.classList.remove('active'));
  const bloc = document.querySelector(`.params-block[data-debit="${e.target.value}"]`);
  if (bloc) bloc.classList.add('active');
  if (currentPoints.length > 0) {
    currentTensions = lireTensions(currentPoints.length);
    afficherDebitChart(currentTensions);
  }
});

document.getElementById('btn-preview').addEventListener('click', () => {
  currentPoints = lireParams();
  currentTensions = lireTensions(currentPoints.length);
  canvas.setPoints(currentPoints);
  afficherDebitChart(currentTensions);
  status.textContent = `${currentPoints.length} points.`;
});

btnLancer.addEventListener('click', async () => {
  if (currentPoints.length < 2) { status.textContent = "Prévisualisez d'abord."; return; }

  btnLancer.disabled = true;
  status.textContent = 'Exécution en cours…';

  const body = { points: currentPoints };
  if (currentTensions) body.tensions = currentTensions;
  const res = await fetch('/api/trajectoire', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    status.textContent = 'Erreur : ' + (err.detail || res.status);
    btnLancer.disabled = false;
    return;
  }

  es = new EventSource('/api/events');
  es.onmessage = (e) => {
    const data = JSON.parse(e.data);
    if (data.type === 'point') {
      canvas.markProgress(data.index);
      status.textContent = `Point ${data.index + 1} / ${currentPoints.length}`;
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
  status.textContent = "Arrêt d'urgence.";
});
