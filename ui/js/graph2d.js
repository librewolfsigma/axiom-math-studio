/* Axiom 2D grapher: explicit, implicit (marching squares), inequalities,
 * polar, parametric, points, vectors, sliders, trace, pan/zoom/pinch.
 * Canvas 2D, DPR-aware, touch-friendly. */
(function (global) {
  'use strict';

  function niceStep(raw) {
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    let step;
    if (norm < 1.5) step = 1;
    else if (norm < 3) step = 2;
    else if (norm < 7) step = 5;
    else step = 10;
    return step * mag;
  }

  function fmtTick(v, step) {
    if (Math.abs(v) < step * 1e-6) return '0';
    const digits = Math.max(0, -Math.floor(Math.log10(step)) + (step / Math.pow(10, -Math.floor(Math.log10(step))) >= 1 ? 0 : 0));
    const d = Math.max(0, Math.min(8, -Math.floor(Math.log10(step) - 1e-9)));
    return v.toFixed(d);
  }

  class Graph2D {
    constructor(canvas, provider) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.provider = provider; // () => [{kind, fn|node, color, visible, label, ...}]
      this.view = { cx: 0, cy: 0, spanX: 16 };
      this.trace = { active: false, x: null, y: null };
      this.settings = { grid: true, minorGrid: true, axisLabels: true, angleUnit: 'rad' };
      this._bindEvents();
    }

    setSettings(s) { Object.assign(this.settings, s); this.draw(); }
    resetView() { this.view = { cx: 0, cy: 0, spanX: 16 }; this.draw(); }
    zoom(factor, pxX, pyY) { this.zoomTo(factor, pxX, pyY); }

    _scale() {
      const r = this.canvas.getBoundingClientRect();
      return r.width / this.view.spanX;
    }

    _toWorldX(px) { const r = this.canvas.getBoundingClientRect(); return this.view.cx + (px - r.width / 2) / this._scale(); }
    _toWorldY(px) { const r = this.canvas.getBoundingClientRect(); return this.view.cy - (px - r.height / 2) / this._scale(); }
    _pxX(wx) { const r = this.canvas.getBoundingClientRect(); return r.width / 2 + (wx - this.view.cx) * this._scale(); }
    _pxY(wy) { const r = this.canvas.getBoundingClientRect(); return r.height / 2 - (wy - this.view.cy) * this._scale(); }

    _bindEvents() {
      const c = this.canvas;
      c.style.touchAction = 'none';
      const pointers = new Map();
      let lastPinch = 0;

      c.addEventListener('pointerdown', (e) => {
        c.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      });
      c.addEventListener('pointermove', (e) => {
        if (pointers.has(e.pointerId)) {
          const prev = pointers.get(e.pointerId);
          const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.size === 1) {
            const sx = this._scale();
            this.view.cx -= dx / sx;
            this.view.cy += dy / sx;
            this.draw();
          } else if (pointers.size === 2) {
            const pts = Array.from(pointers.values());
            const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            if (lastPinch > 0) {
              const rect = c.getBoundingClientRect();
              const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
              const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
              this.zoom(lastPinch / d, midX, midY);
            }
            lastPinch = d;
          }
        } else if (this.trace.active) {
          const rect = c.getBoundingClientRect();
          this.trace.x = this._toWorldX(e.clientX - rect.left);
          this.trace.y = this._toWorldY(e.clientY - rect.top);
          this.draw();
        }
      });
      const up = (e) => {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) lastPinch = 0;
      };
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', up);
      c.addEventListener('pointerleave', up);
      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = c.getBoundingClientRect();
        const factor = Math.exp(e.deltaY * 0.0015);
        this.zoomTo(factor, e.clientX - rect.left, e.clientY - rect.top);
      }, { passive: false });
    }

    zoomTo(factor, pxX, pyY) {
      const r = this.canvas.getBoundingClientRect();
      const px = pxX !== undefined ? pxX : r.width / 2;
      const py = pyY !== undefined ? pyY : r.height / 2;
      const wx = this._toWorldX(px);
      const wy = this._toWorldY(py);
      this.view.spanX = Math.min(1e7, Math.max(1e-6, this.view.spanX * factor));
      const sx = this._scale();
      // keep the world point under the same pixel
      this.view.cx = wx - (px - r.width / 2) / sx;
      this.view.cy = wy + (py - r.height / 2) / sx;
      this.draw();
    }

    resize() {
      const r = this.canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.max(1, Math.round(r.width * dpr));
      this.canvas.height = Math.max(1, Math.round(r.height * dpr));
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }

    makeScope(extra) {
      const s = Object.assign({}, extra || {});
      s.__angleUnit = this.settings.angleUnit;
      return s;
    }

    /* ------------ drawing ------------ */
    draw() {
      const ctx = this.ctx;
      const r = this.canvas.getBoundingClientRect();
      const W = r.width, H = r.height;
      if (W < 2 || H < 2) return;
      const css = getComputedStyle(this.canvas);
      const theme = {
        bg: css.getPropertyValue('--graph-bg').trim() || '#0f1420',
        grid: css.getPropertyValue('--graph-grid').trim() || '#1d2436',
        gridMinor: css.getPropertyValue('--graph-grid-minor').trim() || '#161c2b',
        axis: css.getPropertyValue('--graph-axis').trim() || '#3c4a66',
        text: css.getPropertyValue('--graph-text').trim() || '#8b95ab'
      };
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, W, H);

      const sx = this._scale();
      const step = niceStep(this.view.spanX / 8);
      const sy = sx; // uniform aspect

      if (this.settings.grid) {
        if (this.settings.minorGrid) {
          ctx.strokeStyle = theme.gridMinor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          const m = step / 5;
          for (let x = Math.ceil((this.view.cx - W / 2 / sx) / m) * m; x <= this.view.cx + W / 2 / sx; x += m) {
            const px = Math.round(this._pxX(x)) + 0.5;
            ctx.moveTo(px, 0); ctx.lineTo(px, H);
          }
          for (let y = Math.ceil((this.view.cy - H / 2 / sy) / m) * m; y <= this.view.cy + H / 2 / sy; y += m) {
            const py = Math.round(this._pxY(y)) + 0.5;
            ctx.moveTo(0, py); ctx.lineTo(W, py);
          }
          ctx.stroke();
        }
        ctx.strokeStyle = theme.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = Math.ceil((this.view.cx - W / 2 / sx) / step) * step; x <= this.view.cx + W / 2 / sx; x += step) {
          const px = Math.round(this._pxX(x)) + 0.5;
          ctx.moveTo(px, 0); ctx.lineTo(px, H);
        }
        for (let y = Math.ceil((this.view.cy - H / 2 / sy) / step) * step; y <= this.view.cy + H / 2 / sy; y += step) {
          const py = Math.round(this._pxY(y)) + 0.5;
          ctx.moveTo(0, py); ctx.lineTo(W, py);
        }
        ctx.stroke();
      }

      // axes
      ctx.strokeStyle = theme.axis;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const ax = this._pxY(0), ay = this._pxX(0);
      ctx.moveTo(0, Math.round(ax) + 0.5); ctx.lineTo(W, Math.round(ax) + 0.5);
      ctx.moveTo(Math.round(ay) + 0.5, 0); ctx.lineTo(Math.round(ay) + 0.5, H);
      ctx.stroke();

      // tick labels
      if (this.settings.axisLabels) {
        ctx.fillStyle = theme.text;
        ctx.font = '11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (let x = Math.ceil((this.view.cx - W / 2 / sx) / step) * step; x <= this.view.cx + W / 2 / sx; x += step) {
          if (Math.abs(x) < step * 1e-6) continue;
          ctx.fillText(fmtTick(x, step), this._pxX(x), Math.min(H - 14, Math.max(2, ax + 4)));
        }
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (let y = Math.ceil((this.view.cy - H / 2 / sy) / step) * step; y <= this.view.cy + H / 2 / sy; y += step) {
          if (Math.abs(y) < step * 1e-6) continue;
          ctx.fillText(fmtTick(y, step), Math.min(W - 4, Math.max(24, ay - 6)), this._pxY(y));
        }
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('0', ay - 5, ax + 4);
      }

      // curves
      const rows = this.provider().filter(rr => rr.visible && !rr.error);
      for (const row of rows) {
        try { this._drawRow(row, ctx); }
        catch (err) { /* skip broken row */ }
      }

      if (this.trace.active && this.trace.x !== null) {
        ctx.strokeStyle = theme.text;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(this._pxX(this.trace.x), 0);
        ctx.lineTo(this._pxX(this.trace.x), H);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const row of rows) {
          if (row.kind === 'explicit' && row.fn) {
            try {
              const s = this.makeScope(row.scope);
              s.x = this.trace.x;
              const y = row.fn(s);
              if (isFinite(y)) {
                ctx.fillStyle = row.color;
                ctx.beginPath();
                ctx.arc(this._pxX(this.trace.x), this._pxY(y), 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.font = '12px system-ui, sans-serif';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'bottom';
                ctx.fillText('(' + fmtTick(this.trace.x, this.view.spanX / 400) + ', ' + fmtTick(y, this.view.spanX / 400) + ')',
                  this._pxX(this.trace.x) + 8, this._pxY(y) - 6);
              }
            } catch (err) { }
          }
        }
      }
    }

    _drawRow(row, ctx) {
      const s0 = this.makeScope(row.scope);
      const r = this.canvas.getBoundingClientRect();
      const W = r.width, H = r.height;
      const sx = this._scale();
      const spanY = H / sx;
      ctx.strokeStyle = row.color;
      ctx.fillStyle = row.color;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';

      if (row.kind === 'explicit' && row.fn) {
        const fn = row.fn;
        const stepPx = 1;
        let prevY = null, prevPx = null;
        ctx.beginPath();
        let started = false;
        for (let px = 0; px <= W; px += stepPx) {
          const x = this.view.cx + (px - W / 2) / sx;
          let y;
          try { s0.x = x; y = fn(s0); } catch (err) { y = NaN; }
          if (!isFinite(y)) { started = false; prevY = null; continue; }
          if (Math.abs(y) > 1e6) { started = false; prevY = null; continue; }
          const py = H / 2 - (y - this.view.cy) * sx;
          // discontinuity detection: huge jump + sign flip of slope
          if (prevY !== null && Math.abs(y - prevY) > spanY * 2) {
            started = false;
          }
          if (!started) { ctx.moveTo(px, py); started = true; }
          else ctx.lineTo(px, py);
          prevY = y; prevPx = px;
        }
        ctx.stroke();
      } else if (row.kind === 'inequality' && row.fn) {
        const fn = row.fn;
        const test = row.test || (d => d < 0);
        const cell = 4;
        ctx.globalAlpha = 0.16;
        for (let px = 0; px < W; px += cell) {
          for (let py = 0; py < H; py += cell) {
            const x = this.view.cx + (px + cell / 2 - W / 2) / sx;
            const y = this.view.cy - (py + cell / 2 - H / 2) / sx;
            let v;
            try { s0.x = x; s0.y = y; v = fn(s0); } catch (err) { v = NaN; }
            if (isFinite(v) && test(v)) ctx.fillRect(px, py, cell, cell);
          }
        }
        ctx.globalAlpha = 1;
        this._march(row, ctx, s0, true);
      } else if (row.kind === 'implicit' && row.fn) {
        this._march(row, ctx, s0, false);
      } else if (row.kind === 'polar' && row.fn) {
        const fn = row.fn;
        const tMax = this.settings.thetaMax || (2 * Math.PI);
        const N = 1200;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= N; i++) {
          const th = tMax * i / N;
          let rr;
          try { s0.theta = th; rr = fn(s0); } catch (err) { rr = NaN; }
          if (!isFinite(rr)) { started = false; continue; }
          const x = rr * Math.cos(th), y = rr * Math.sin(th);
          const px = W / 2 + (x - this.view.cx) * sx;
          const py = H / 2 - (y - this.view.cy) * sx;
          if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
        }
        ctx.stroke();
      } else if (row.kind === 'parametric' && row.fn) {
        const fn = row.fn; // returns [x, y]
        const tMin = this.settings.tMin !== undefined ? this.settings.tMin : 0;
        const tMax = this.settings.tMax !== undefined ? this.settings.tMax : 2 * Math.PI;
        const N = 1000;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= N; i++) {
          const t = tMin + (tMax - tMin) * i / N;
          let p;
          try { s0.t = t; p = fn(s0); } catch (err) { p = null; }
          if (!p || !isFinite(p[0]) || !isFinite(p[1])) { started = false; continue; }
          const px = W / 2 + (p[0] - this.view.cx) * sx;
          const py = H / 2 - (p[1] - this.view.cy) * sx;
          if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
        }
        ctx.stroke();
      } else if (row.kind === 'point' && row.value) {
        const [x, y] = row.value;
        const px = W / 2 + (x - this.view.cx) * sx;
        const py = H / 2 - (y - this.view.cy) * sx;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(row.label || ('(' + fmtTick(x, this.view.spanX / 400) + ', ' + fmtTick(y, this.view.spanX / 400) + ')'), px + 7, py - 5);
      } else if (row.kind === 'vector' && row.value) {
        const [x, y] = row.value;
        const px = W / 2 + (x - this.view.cx) * sx;
        const py = H / 2 - (y - this.view.cy) * sx;
        const ox = W / 2 + (0 - this.view.cx) * sx;
        const oy = H / 2 - (0 - this.view.cy) * sx;
        const ang = Math.atan2(oy - py, px - ox);
        this._arrow(ctx, ox, oy, px, py, ang);
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(row.label || '[' + fmtTick(x, 0.1) + ', ' + fmtTick(y, 0.1) + ']', px + 7, py - 5);
      }
    }

    _arrow(ctx, x0, y0, x1, y1, ang) {
      const head = 9;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - head * Math.cos(ang - 0.4), y1 - head * Math.sin(ang - 0.4));
      ctx.lineTo(x1 - head * Math.cos(ang + 0.4), y1 - head * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fill();
    }

    /* marching squares for F(x,y)=0 */
    _march(row, ctx, s0, dashed) {
      const r = this.canvas.getBoundingClientRect();
      const W = r.width, H = r.height;
      const sx = this._scale();
      const fn = row.fn;
      const cols = Math.min(160, Math.max(40, Math.round(W / 8)));
      const rowsN = Math.min(120, Math.max(30, Math.round(H / 8)));
      const xMin = this.view.cx - W / 2 / sx, xMax = this.view.cx + W / 2 / sx;
      const yMin = this.view.cy - H / 2 / sx, yMax = this.view.cy + H / 2 / sx;
      const dx = (xMax - xMin) / cols, dy = (yMax - yMin) / rowsN;
      const vals = [];
      for (let j = 0; j <= rowsN; j++) {
        vals.push([]);
        for (let i = 0; i <= cols; i++) {
          const x = xMin + i * dx, y = yMin + j * dy;
          let v;
          try { s0.x = x; s0.y = y; v = fn(s0); } catch (err) { v = NaN; }
          vals[j].push(isFinite(v) ? v : NaN);
        }
      }
      if (dashed) { ctx.setLineDash([6, 5]); ctx.lineWidth = 1.8; }
      ctx.beginPath();
      for (let j = 0; j < rowsN; j++) {
        for (let i = 0; i < cols; i++) {
          const corners = [
            { x: i, y: j, v: vals[j][i] },
            { x: i + 1, y: j, v: vals[j][i + 1] },
            { x: i + 1, y: j + 1, v: vals[j + 1][i + 1] },
            { x: i, y: j + 1, v: vals[j + 1][i] }
          ];
          const segs = [];
          for (let k = 0; k < 4; k++) {
            const a = corners[k], b = corners[(k + 1) % 4];
            if (isNaN(a.v) || isNaN(b.v)) continue;
            if ((a.v < 0) !== (b.v < 0)) {
              const t = a.v / (a.v - b.v);
              segs.push({
                px: this._pxX(xMin + (a.x + t * (b.x - a.x)) * dx),
                py: this._pxY(yMin + (a.y + t * (b.y - a.y)) * dy)
              });
            }
          }
          if (segs.length >= 2) {
            ctx.moveTo(segs[0].px, segs[0].py);
            ctx.lineTo(segs[1].px, segs[1].py);
            if (segs.length === 4) {
              ctx.moveTo(segs[2].px, segs[2].py);
              ctx.lineTo(segs[3].px, segs[3].py);
            }
          }
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 2.2;
    }
  }

  global.AxiomGraph2D = Graph2D;
})(typeof window !== 'undefined' ? window : globalThis);
