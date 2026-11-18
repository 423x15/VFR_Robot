/**
 * CanvasVFR — canvas zoomable/pannable + dessin main levée + feedback SSE.
 * Espace de travail : 400×400 mm, coordonnées en mm dans [0, 400].
 */
export class CanvasVFR {
  constructor(canvasEl, largeur_mm = 400, hauteur_mm = 400) {
    this._el = canvasEl;
    this._ctx = canvasEl.getContext('2d');
    this._W = largeur_mm;
    this._H = hauteur_mm;

    this._scale = 1;
    this._tx = 0;
    this._ty = 0;

    this._points = [];
    this._progressIndex = -1;
    this._robotPos = null;
    this._drawing = false;

    this._debitTensions = null;
    this._debitNodes = null;
    this._debitSelectedNode = -1;

    this._ptrs = {};
    this._pinchDist = null;

    window.addEventListener('resize', () => this._resize());
    this._resize();

    this._el.addEventListener('pointerdown',   e => this._onDown(e));
    this._el.addEventListener('pointermove',   e => this._onMove(e));
    this._el.addEventListener('pointerup',     e => this._onUp(e));
    this._el.addEventListener('pointercancel', e => this._onUp(e));
    this._el.addEventListener('wheel',         e => this._onWheel(e), { passive: false });
  }

  startDraw() {
    this._drawing = true;
    this._points = [];
    this._progressIndex = -1;
    this._robotPos = null;
    this._debitTensions = null;
    this._debitNodes = null;
    this._debitSelectedNode = -1;
    this._render();
  }
  stopDraw() { this._drawing = false; }

  setDebitProfile(tensions, nodes = null, selectedNode = -1) {
    this._debitTensions = tensions && tensions.length > 0 ? tensions : null;
    this._debitNodes = nodes && nodes.length > 0 ? nodes.map(n => ({ ...n })) : null;
    this._debitSelectedNode = selectedNode;
    this._render();
  }

  clearDebitProfile() {
    this._debitTensions = null;
    this._debitNodes = null;
    this._debitSelectedNode = -1;
    this._render();
  }

  _tensionToColor(t) {
    const f = Math.max(0, Math.min(1, t / 10));
    return `hsl(${Math.round(220 - f * 100)}, 80%, 55%)`;
  }

  _arcFractions() {
    const pts = this._points;
    if (pts.length < 2) return pts.map((_, i) => i);
    const lens = [0];
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
      lens.push(lens[i - 1] + Math.hypot(x2 - x1, y2 - y1));
    }
    const total = lens[lens.length - 1];
    return total > 0 ? lens.map(l => l / total) : lens.map((_, i) => i / (lens.length - 1));
  }

  _pointAtFraction(fracs, f) {
    for (let i = 0; i < fracs.length - 1; i++) {
      if (f <= fracs[i + 1]) {
        return (f - fracs[i]) > (fracs[i + 1] - f) ? i + 1 : i;
      }
    }
    return fracs.length - 1;
  }

  getPoints() { return this._points.slice(); }

  setPoints(pts) {
    this._points = pts.slice();
    this._progressIndex = -1;
    this._robotPos = null;
    this._render();
  }

  clear() {
    this._points = [];
    this._progressIndex = -1;
    this._robotPos = null;
    this._render();
  }

  markProgress(index) {
    this._progressIndex = index;
    this._render();
  }

  // Position (mm) du robot estimée par le serveur : le tracé passe au vert jusqu'au point le plus
  // proche (recherche vers l'avant seulement : le chemin ne revient pas en arrière).
  markPosition(x, y) {
    this._robotPos = [x, y];
    let best = Math.max(this._progressIndex, 0), bd = Infinity;
    const fin = Math.min(this._points.length, best + 400);
    for (let k = best; k < fin; k++) {
      const d = Math.hypot(this._points[k][0] - x, this._points[k][1] - y);
      if (d < bd) { bd = d; best = k; }
    }
    this._progressIndex = best;
    this._render();
  }

  pxToMm(x_px, y_px) {
    return {
      x_mm: Math.max(0, Math.min(this._W, (x_px - this._tx) / this._scale)),
      y_mm: Math.max(0, Math.min(this._H, (y_px - this._ty) / this._scale)),
    };
  }

  _resize() {
    const parent = this._el.parentElement;
    const w = parent ? parent.clientWidth  : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    if (w === 0 || h === 0) return;
    this._el.width  = w;
    this._el.height = h;
    const fit = Math.min(w, h) / Math.max(this._W, this._H);
    this._scale = fit;
    this._tx = (w - this._W * fit) / 2;
    this._ty = (h - this._H * fit) / 2;
    this._render();
  }

  _pointerPos(e) {
    const rect = this._el.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  _pinchDistance() {
    const pts = Object.values(this._ptrs);
    if (pts.length < 2) return null;
    const [a, b] = pts;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  _onDown(e) {
    e.preventDefault();
    this._el.setPointerCapture(e.pointerId);
    const pos = this._pointerPos(e);
    this._ptrs[e.pointerId] = pos;

    if (Object.keys(this._ptrs).length >= 2) {
      this._pinchDist = this._pinchDistance();
      return;
    }

    if (e.isPrimary && this._drawing) {
      const { x_mm, y_mm } = this.pxToMm(pos.x, pos.y);
      this._points.push([x_mm, y_mm]);
      this._render();
    }
  }

  _onMove(e) {
    e.preventDefault();
    const pos = this._pointerPos(e);
    const prevPos = this._ptrs[e.pointerId];
    this._ptrs[e.pointerId] = pos;

    if (Object.keys(this._ptrs).length >= 2) {
      const newDist = this._pinchDistance();
      if (this._pinchDist && newDist) {
        const ratio = newDist / this._pinchDist;
        const pts = Object.values(this._ptrs);
        const cx = (pts[0].x + pts[1].x) / 2;
        const cy = (pts[0].y + pts[1].y) / 2;
        this._applyZoom(ratio, cx, cy);
        this._pinchDist = newDist;
      }
      return;
    }

    if (e.isPrimary && !this._drawing && e.buttons > 0 && prevPos) {
      this._tx += pos.x - prevPos.x;
      this._ty += pos.y - prevPos.y;
      this._render();
      return;
    }

    if (e.isPrimary && this._drawing && e.buttons > 0) {
      const { x_mm, y_mm } = this.pxToMm(pos.x, pos.y);
      const last = this._points[this._points.length - 1];
      if (!last || Math.hypot(x_mm - last[0], y_mm - last[1]) > 0.5) {
        this._points.push([x_mm, y_mm]);
        this._render();
      }
    }
  }

  _onUp(e) {
    delete this._ptrs[e.pointerId];
    this._pinchDist = Object.keys(this._ptrs).length >= 2 ? this._pinchDistance() : null;
  }

  _onWheel(e) {
    e.preventDefault();
    const rect = this._el.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    this._applyZoom(e.deltaY < 0 ? 1.1 : 0.9, cx, cy);
  }

  _applyZoom(ratio, cx, cy) {
    const newScale = Math.max(0.5, Math.min(10, this._scale * ratio));
    const actual = newScale / this._scale;
    this._tx = cx - actual * (cx - this._tx);
    this._ty = cy - actual * (cy - this._ty);
    this._scale = newScale;
    this._render();
  }

  _render() {
    const ctx = this._ctx;
    const W = this._el.width;
    const H = this._el.height;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.setTransform(this._scale, 0, 0, this._scale, this._tx, this._ty);

    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, this._W, this._H);

    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 0.5 / this._scale;
    for (let x = 0; x <= this._W; x += 50) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this._H); ctx.stroke();
    }
    for (let y = 0; y <= this._H; y += 50) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this._W, y); ctx.stroke();
    }

    if (this._points.length > 1) {
      ctx.lineWidth = 2 / this._scale;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (this._debitTensions && this._debitTensions.length >= this._points.length) {
        for (let i = 1; i < this._points.length; i++) {
          const [x1, y1] = this._points[i - 1];
          const [x2, y2] = this._points[i];
          ctx.strokeStyle = this._tensionToColor(this._debitTensions[i - 1]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      } else {
        for (let i = 1; i < this._points.length; i++) {
          const [x1, y1] = this._points[i - 1];
          const [x2, y2] = this._points[i];
          ctx.strokeStyle = (i - 1) <= this._progressIndex ? '#2ecc71' : '#e94560';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }

      if (this._progressIndex >= 0 && this._progressIndex < this._points.length) {
        const [px, py] = this._robotPos || this._points[this._progressIndex];
        ctx.fillStyle = '#2ecc71';
        ctx.beginPath();
        ctx.arc(px, py, 3 / this._scale, 0, 2 * Math.PI);
        ctx.fill();
      }

      if (this._debitTensions && this._debitNodes && this._debitNodes.length > 0) {
        const fracs = this._arcFractions();
        this._debitNodes.forEach((node, idx) => {
          const ptIdx = this._pointAtFraction(fracs, node.pos);
          const [px, py] = this._points[ptIdx];
          const sel = idx === this._debitSelectedNode;
          ctx.fillStyle = sel ? '#fff' : 'rgba(255, 220, 50, 0.9)';
          ctx.beginPath();
          ctx.arc(px, py, (sel ? 6 : 4) / this._scale, 0, 2 * Math.PI);
          ctx.fill();
          if (sel) {
            ctx.fillStyle = '#222';
            ctx.font = `bold ${10 / this._scale}px monospace`;
            ctx.textAlign = 'center';
            ctx.fillText(node.val.toFixed(1) + ' V', px, py - 8 / this._scale);
          }
        });
      }
    }

    ctx.restore();
  }
}
