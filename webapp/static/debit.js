/**
 * debit.js — éditeur de profil de débit partagé (démo + test).
 * Exporte : EditeurDebit, genDebitConstant, genDebitRampe, genDebitSinus,
 *           genDebitPerso, lireTensions, initDebitProfil, afficherDebitChart.
 */

// ------------------------------------------------------------------ générateurs

export function genDebitConstant(val, n) {
  return Array(n).fill(val);
}

export function genDebitRampe(debut, fin, n) {
  if (n <= 1) return [debut];
  return Array.from({ length: n }, (_, i) => debut + (fin - debut) * i / (n - 1));
}

export function genDebitSinus(moy, amp, freq, n) {
  return Array.from({ length: n }, (_, i) => moy + amp * Math.sin(2 * Math.PI * freq * i));
}

export function genDebitPerso(nodes, n) {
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

// ------------------------------------------------------------------ lireTensions

export function lireTensions(n, editeur) {
  const v = id => parseFloat(document.getElementById(id)?.value ?? '0');
  const profil = document.getElementById('debit-profil')?.value ?? 'aucun';
  if (profil === 'constant') return genDebitConstant(v('d_cst'), n);
  if (profil === 'rampe')    return genDebitRampe(v('d_debut'), v('d_fin'), n);
  if (profil === 'sinus')    return genDebitSinus(v('d_moy'), v('d_amp'), v('d_freq'), n);
  if (profil === 'perso')    return editeur ? genDebitPerso(editeur.getNodes(), n) : null;
  return null;
}

// ------------------------------------------------------------------ EditeurDebit

export class EditeurDebit {
  constructor(canvasEl, { plusBtn, moinsBtn, infoEl, valInput, onChange = null }) {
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
    this._onChange = onChange;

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
      this._onChange?.(this._nodes, this._selected);
    });

    this._updateInfo();
    this._render();
  }

  getNodes() { return this._nodes.map(n => ({ ...n })); }
  get selectedIndex() { return this._selected; }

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
    this._onChange?.(this._nodes, this._selected);
  }

  _addNode() {
    let maxGap = 0, ins = 0;
    for (let i = 0; i < this._nodes.length - 1; i++) {
      const g = this._nodes[i + 1].pos - this._nodes[i].pos;
      if (g > maxGap) { maxGap = g; ins = i; }
    }
    const midPos = (this._nodes[ins].pos + this._nodes[ins + 1].pos) / 2;
    const midVal = (this._nodes[ins].val + this._nodes[ins + 1].val) / 2;
    this._nodes.splice(ins + 1, 0, {
      pos: Math.round(midPos * 1000) / 1000,
      val: Math.round(midVal * 10) / 10,
    });
    this._selected = ins + 1;
    this._drag = null;
    this._updateInfo();
    this._render();
    this._onChange?.(this._nodes, this._selected);
  }

  _removeNode() {
    if (this._selected === null || this._selected === 0 || this._selected === this._nodes.length - 1) return;
    this._nodes.splice(this._selected, 1);
    this._selected = Math.min(this._selected, this._nodes.length - 1);
    this._drag = null;
    this._updateInfo();
    this._render();
    this._onChange?.(this._nodes, this._selected);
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

// ------------------------------------------------------------------ afficherDebitChart

export function afficherDebitChart(chartEl, tensions) {
  if (!chartEl) return;
  if (!tensions || tensions.length === 0) { chartEl.style.display = 'none'; return; }
  chartEl.style.display = 'block';
  const ctx = chartEl.getContext('2d');
  const W = chartEl.width, H = chartEl.height;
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
