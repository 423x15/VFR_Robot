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

function genDebitPerso(nodes, n) {
  if (n <= 1) return [nodes[0]?.val ?? 0];
  return Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    for (let j = 0; j < nodes.length - 1; j++) {
      if (t <= nodes[j + 1].pos) {
        const dp = nodes[j + 1].pos - nodes[j].pos;
        const frac = dp > 0 ? (t - nodes[j].pos) / dp : 0;
        return nodes[j].val + frac * (nodes[j + 1].val - nodes[j].val);
      }
    }
    return nodes[nodes.length - 1].val;
  });
}

// ------------------------------------------------------------------ éditeur de débit (nœuds dynamiques)

class EditeurDebit {
  constructor(canvasEl, { plusBtn, moinsBtn, infoEl, valInput }) {
    this._el = canvasEl;
    this._ctx = canvasEl.getContext('2d');
    this._W = canvasEl.width;
    this._H = canvasEl.height;
    this._nodes = [
      { pos: 0, val: 5 }, { pos: 0.25, val: 5 }, { pos: 0.5, val: 5 },
      { pos: 0.75, val: 5 }, { pos: 1, val: 5 },
    ];
    this._selected = null;
    this._drag = null;
    this._plus   = plusBtn;
    this._moins  = moinsBtn;
    this._info   = infoEl;
    this._valInp = valInput;

    this._el.addEventListener('pointerdown',   e => this._onDown(e));
    this._el.addEventListener('pointermove',   e => this._onMove(e));
    this._el.addEventListener('pointerup',     () => this._onUp());
    this._el.addEventListener('pointercancel', () => this._onUp());

    plusBtn.addEventListener('click',  () => this._addNode());
    moinsBtn.addEventListener('click', () => this._removeNode());

    valInput.addEventListener('input', () => {
      if (this._selected === null) return;
      const v = Math.max(0, Math.min(10, parseFloat(valInput.value) || 0));
      this._nodes[this._selected].val = Math.round(v * 10) / 10;
      this._updateInfo();
      this._render();
    });

    this._updateInfo();
    this._render();
  }

  getNodes() { return this._nodes.map(n => ({ ...n })); }

  _nodeX(i)  { return 2 + this._nodes[i].pos * (this._W - 4); }
  _valToY(v) { return this._H - 4 - (v / 10) * (this._H - 8); }
  _yToVal(y) { return Math.max(0, Math.min(10, (1 - (y - 4) / (this._H - 8)) * 10)); }
  _xToPos(x) { return Math.max(0, Math.min(1, (x - 2) / (this._W - 4))); }

  _nearestNode(x, y) {
    let best = null, bestD = Infinity;
    for (let i = 0; i < this._nodes.length; i++) {
      const d = Math.hypot(x - this._nodeX(i), y - this._valToY(this._nodes[i].val));
      if (d < bestD) { bestD = d; best = i; }
    }
    return bestD < 24 ? best : null;
  }

  _pointerPos(e) {
    const r = this._el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  _onDown(e) {
    e.preventDefault();
    this._el.setPointerCapture(e.pointerId);
    const { x, y } = this._pointerPos(e);
    const idx = this._nearestNode(x, y);
    if (idx !== null) {
      this._drag = idx;
      this._selected = idx;
      this._applyDrag(x, y);
    }
  }

  _onMove(e) {
    if (this._drag === null) return;
    e.preventDefault();
    const { x, y } = this._pointerPos(e);
    this._applyDrag(x, y);
  }

  _onUp() { this._drag = null; this._render(); }

  _applyDrag(x, y) {
    const i = this._drag;
    this._nodes[i].val = Math.round(this._yToVal(y) * 10) / 10;
    if (i > 0 && i < this._nodes.length - 1) {
      const pMin = this._nodes[i - 1].pos + 0.02;
      const pMax = this._nodes[i + 1].pos - 0.02;
      this._nodes[i].pos = Math.round(Math.max(pMin, Math.min(pMax, this._xToPos(x))) * 1000) / 1000;
    }
    this._updateInfo();
    this._render();
  }

  _addNode() {
    let maxGap = 0, ins = 0;
    for (let i = 0; i < this._nodes.length - 1; i++) {
      const g = this._nodes[i + 1].pos - this._nodes[i].pos;
      if (g > maxGap) { maxGap = g; ins = i; }
    }
    const midPos = (this._nodes[ins].pos + this._nodes[ins + 1].pos) / 2;
    const midVal = (this._nodes[ins].val + this._nodes[ins + 1].val) / 2;
    this._nodes.splice(ins + 1, 0, { pos: Math.round(midPos * 1000) / 1000, val: Math.round(midVal * 10) / 10 });
    this._selected = ins + 1;
    this._drag = null;
    this._updateInfo();
    this._render();
  }

  _removeNode() {
    if (this._selected === null || this._selected === 0 || this._selected === this._nodes.length - 1) return;
    this._nodes.splice(this._selected, 1);
    this._selected = Math.min(this._selected, this._nodes.length - 1);
    this._drag = null;
    this._updateInfo();
    this._render();
  }

  _updateInfo() {
    const sel = this._selected;
    if (sel === null) {
      this._info.textContent = 'Sélectionner un nœud';
      this._valInp.value = '';
    } else {
      const n = this._nodes[sel];
      this._info.textContent = `Nœud ${sel + 1}/${this._nodes.length} · ${Math.round(n.pos * 100)}%`;
      this._valInp.value = n.val.toFixed(1);
    }
    const canRemove = sel !== null && sel > 0 && sel < this._nodes.length - 1;
    this._moins.disabled = !canRemove;
  }

  _render() {
    const ctx = this._ctx;
    const { _W: W, _H: H } = this;
    ctx.clearRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 0.5;
    [0, 2.5, 5, 7.5, 10].forEach(v => {
      const y = this._valToY(v);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    });

    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.font = '8px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('10V', 3, this._valToY(10) + 9);
    ctx.fillText(' 0V', 3, this._valToY(0) - 2);

    ctx.strokeStyle = '#2ecc71';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this._nodes.forEach((n, i) => {
      const x = this._nodeX(i), y = this._valToY(n.val);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    this._nodes.forEach((n, i) => {
      const x = this._nodeX(i), y = this._valToY(n.val);
      const sel = i === this._selected;
      ctx.fillStyle = sel ? '#fff' : '#2ecc71';
      ctx.beginPath();
      ctx.arc(x, y, sel ? 7 : 5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.arc(x, H - 2, 2, 0, 2 * Math.PI);
      ctx.fill();
    });

    if (this._drag !== null) {
      const n = this._nodes[this._drag];
      const x = this._nodeX(this._drag), y = this._valToY(n.val);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(n.val.toFixed(1) + ' V', x, Math.max(12, y - 10));
    }
  }
}

function lireTensions(n) {
  const v = id => parseFloat(document.getElementById(id).value);
  const profil = document.getElementById('debit-profil').value;
  if (profil === 'constant') return genDebitConstant(v('d_cst'), n);
  if (profil === 'rampe')    return genDebitRampe(v('d_debut'), v('d_fin'), n);
  if (profil === 'sinus')    return genDebitSinus(v('d_moy'), v('d_amp'), v('d_freq'), n);
  if (profil === 'perso')    return genDebitPerso(_editeurDebit.getNodes(), n);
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

const _editeurDebit = new EditeurDebit(
  document.getElementById('debit-draw'),
  {
    plusBtn:  document.getElementById('debit-plus'),
    moinsBtn: document.getElementById('debit-moins'),
    infoEl:   document.getElementById('debit-info'),
    valInput: document.getElementById('debit-val'),
  },
);

// ------------------------------------------------------------------ UI

const status = document.getElementById('status');
const btnLancer = document.getElementById('btn-lancer');
let currentPoints = [];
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
  const perso = e.target.value === 'perso';
  if (perso) {
    afficherDebitChart(null);
  } else if (currentPoints.length > 0) {
    afficherDebitChart(lireTensions(currentPoints.length));
  }
});

document.getElementById('btn-preview').addEventListener('click', () => {
  currentPoints = lireParams();
  canvas.setPoints(currentPoints);
  const profil = document.getElementById('debit-profil').value;
  if (profil !== 'perso') afficherDebitChart(lireTensions(currentPoints.length));
  status.textContent = `${currentPoints.length} points.`;
});

btnLancer.addEventListener('click', async () => {
  if (currentPoints.length < 2) { status.textContent = "Prévisualisez d'abord."; return; }

  btnLancer.disabled = true;
  status.textContent = 'Exécution en cours…';

  const tensions = lireTensions(currentPoints.length);
  const body = { points: currentPoints };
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
