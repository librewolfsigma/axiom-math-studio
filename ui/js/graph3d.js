/* Axiom 3D grapher: surfaces z=f(x,y), space curves, 3D points/vectors,
 * orbit camera (perspective/ortho), painter's-algorithm depth sorting,
 * shading, grid planes - plus a complete settings panel. Zero dependencies. */
(function (global) {
  'use strict';

  class Graph3D {
    constructor(canvas, provider) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.provider = provider; // () => [{kind:'surface'|'curve'|'point'|'vector', ...}]
      this.cam = { yaw: -0.65, pitch: 0.42, dist: 16, fov: 46 * Math.PI / 180 };
      this.settings = {
        projection: 'perspective', // or 'ortho'
        density: 24,               // surface grid resolution
        shading: true,
        planes: true,              // xy grid plane
        autoRotate: 0,             // rad/s
        domain: 5                  // [-domain, domain] box
      };
      this._bindEvents();
    }

    setSettings(s) { Object.assign(this.settings, s); }
    resetView() { this.cam = { yaw: -0.65, pitch: 0.42, dist: 16, fov: this.cam.fov }; }

    _bindEvents() {
      const c = this.canvas;
      c.style.touchAction = 'none';
      const pointers = new Map();
      let lastPinch = 0;
      c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
      c.addEventListener('pointermove', (e) => {
        if (!pointers.has(e.pointerId)) return;
        const prev = pointers.get(e.pointerId);
        const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 1) {
          this.cam.yaw -= dx * 0.008;
          this.cam.pitch = Math.min(1.45, Math.max(-1.45, this.cam.pitch + dy * 0.008));
        } else if (pointers.size === 2) {
          const pts = Array.from(pointers.values());
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (lastPinch > 0) this.cam.dist = Math.min(200, Math.max(0.5, this.cam.dist * lastPinch / d));
          lastPinch = d;
        }
      });
      const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) lastPinch = 0; };
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', up);
      c.addEventListener('pointerleave', up);
      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.cam.dist = Math.min(200, Math.max(0.5, this.cam.dist * Math.exp(e.deltaY * 0.0012)));
      }, { passive: false });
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
      s.__angleUnit = this.settings.angleUnit || 'rad';
      return s;
    }

    /* rotate world -> view; camera looks along -z from (0,0,dist) */
    _rot(p) {
      const cy = Math.cos(this.cam.yaw), sy = Math.sin(this.cam.yaw);
      const cp = Math.cos(this.cam.pitch), sp = Math.sin(this.cam.pitch);
      // yaw around z-axis
      const x1 = p[0] * cy - p[1] * sy;
      const y1 = p[0] * sy + p[1] * cy;
      const z1 = p[2];
      // pitch around x-axis
      const y2 = y1 * cp - z1 * sp;
      const z2 = y1 * sp + z1 * cp;
      return [x1, y2, z2];
    }

    _project(p, W, H) {
      const v = this._rot(p);
      const zc = this.cam.dist - v[2];
      if (this.settings.projection === 'ortho') {
        const s = Math.min(W, H) / (this.cam.dist * 0.42);
        return { x: W / 2 + v[0] * s, y: H / 2 - v[1] * s, depth: zc, scale: s };
      }
      const f = (Math.min(W, H) / 2) / Math.tan(this.cam.fov / 2);
      const zcAdj = Math.max(zc, 0.05);
      const k = f / zcAdj;
      return { x: W / 2 + v[0] * k, y: H / 2 - v[1] * k, depth: zc, scale: k };
    }

    draw() {
      const ctx = this.ctx;
      const r = this.canvas.getBoundingClientRect();
      const W = r.width, H = r.height;
      if (W < 2 || H < 2) return;
      const css = getComputedStyle(this.canvas);
      const bg = css.getPropertyValue('--graph-bg').trim() || '#0f1420';
      const axisC = css.getPropertyValue('--graph-axis').trim() || '#3c4a66';
      const gridC = css.getPropertyValue('--graph-grid').trim() || '#1d2436';
      const textC = css.getPropertyValue('--graph-text').trim() || '#8b95ab';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const D = this.settings.domain;
      this._drawAxes(ctx, D, axisC, gridC, textC, W, H);

      const rows = this.provider().filter(rr => rr.visible && !rr.error);
      // collect triangles/quads with depth, sort back-to-front
      const prims = [];
      for (const row of rows) {
        try { this._collectRow(row, prims, W, H); } catch (err) { }
      }
      prims.sort((a, b) => b.depth - a.depth);
      for (const p of prims) p.draw(ctx);
    }

    _drawAxes(ctx, D, axisC, gridC, textC, W, H) {
      const o = this._project([0, 0, 0], W, H);
      const ends = [[D, 0, 0], [0, D, 0], [0, 0, D]];
      const labels = ['x', 'y', 'z'];
      // xy grid plane
      if (this.settings.planes) {
        ctx.strokeStyle = gridC;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const n = 8;
        for (let i = 0; i <= n; i++) {
          const t = -D + 2 * D * i / n;
          const a = this._project([t, -D, 0], W, H);
          const b = this._project([t, D, 0], W, H);
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          const c = this._project([-D, t, 0], W, H);
          const d = this._project([D, t, 0], W, H);
          ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y);
        }
        ctx.stroke();
      }
      // axes lines
      ctx.strokeStyle = axisC;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const pz = this._project([0, 0, 0], W, H);
      for (let k = 0; k < 3; k++) {
        const q = ends[k];
        const p1 = this._project(q, W, H);
        ctx.moveTo(pz.x, pz.y);
        ctx.lineTo(p1.x, p1.y);
      }
      ctx.stroke();
      // labels + ticks
      ctx.fillStyle = textC;
      ctx.font = '12px system-ui, sans-serif';
      for (let k = 0; k < 3; k++) {
        const p1 = this._project(ends[k], W, H);
        ctx.fillText(labels[k], p1.x + 6, p1.y + 6);
      }
      ctx.font = '10px system-ui, sans-serif';
      const step = D <= 5 ? 1 : Math.round(D / 5);
      for (let t = -D; t <= D; t += step) {
        if (t === 0) continue;
        const p = this._project([t, 0, 0], W, H);
        ctx.fillText(String(Math.round(t * 10) / 10), p.x, p.y + 3);
        const q = this._project([0, t, 0], W, H);
        ctx.fillText(String(Math.round(t * 10) / 10), q.x, q.y + 3);
      }
    }

    _collectRow(row, prims, W, H) {
      const s0 = this.makeScope(row.scope);
      const D = this.settings.domain;
      if (row.kind === 'surface' && row.fn) {
        const n = Math.min(48, Math.max(8, this.settings.density));
        const fn = row.fn;
        const grid = [];
        for (let i = 0; i <= n; i++) {
          grid.push([]);
          for (let j = 0; j <= n; j++) {
            const x = -D + 2 * D * i / n;
            const y = -D + 2 * D * j / n;
            let z = NaN;
            try { s0.x = x; s0.y = y; z = fn(s0); } catch (err) { }
            grid[i].push(isFinite(z) ? z : NaN);
          }
        }
        const color = this._hexToRgb(row.color);
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            const pts = [[grid[i][j], i, j], [grid[i + 1][j], i + 1, j], [grid[i + 1][j + 1], i + 1, j + 1], [grid[i][j + 1], i, j + 1]];
            if (pts.some(p => isNaN(p[0]))) continue;
            const world = pts.map(p => [-D + 2 * D * p[1] / n, -D + 2 * D * p[2] / n, p[0]]);
            const proj = world.map(p => this._project(p, W, H));
            const depth = proj.reduce((a, b) => a + b.depth, 0) / 4;
            // normal for shading (view space)
            const u = [world[1][0] - world[0][0], world[1][1] - world[0][1], world[1][2] - world[0][2]];
            const v = [world[3][0] - world[0][0], world[3][1] - world[0][1], world[3][2] - world[0][2]];
            const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            const nv = this._rot(nrm);
            const nl = Math.sqrt(nv[0] * nv[0] + nv[1] * nv[1] + nv[2] * nv[2]) || 1;
            const L = [0.35, -0.45, 0.82];
            let lam = -(nv[0] * L[0] + nv[1] * L[1] + nv[2] * L[2]) / nl;
            lam = 0.45 + 0.55 * Math.max(0, Math.abs(lam));
            if (!this.settings.shading) lam = 0.8;
            prims.push({
              depth: depth,
              draw: (ctx) => {
                ctx.beginPath();
                ctx.moveTo(proj[0].x, proj[0].y);
                for (let k = 1; k < 4; k++) ctx.lineTo(proj[k].x, proj[k].y);
                ctx.closePath();
                ctx.fillStyle = 'rgba(' + Math.round(color[0] * lam) + ',' + Math.round(color[1] * lam) + ',' + Math.round(color[2] * lam) + ',0.92)';
                ctx.fill();
                ctx.strokeStyle = 'rgba(' + Math.round(color[0] * lam * 0.9) + ',' + Math.round(color[1] * lam * 0.9) + ',' + Math.round(color[2] * lam * 0.9) + ',0.9)';
                ctx.lineWidth = 0.5;
                ctx.stroke();
              }
            });
          }
        }
      } else if (row.kind === 'curve' && row.fn) {
        const fn = row.fn;
        const tMin = this.settings.tMin !== undefined ? this.settings.tMin : 0;
        const tMax = this.settings.tMax !== undefined ? this.settings.tMax : 4 * Math.PI;
        const N = 400;
        let prev = null;
        for (let i = 0; i <= N; i++) {
          const t = tMin + (tMax - tMin) * i / N;
          let p;
          try { s0.t = t; p = fn(s0); } catch (err) { p = null; }
          if (!p || !Array.isArray(p) || p.length < 3 || p.some(x => !isFinite(x))) { prev = null; continue; }
          if (prev) {
            const a = this._project(prev, W, H), b = this._project(p, W, H);
            const depth = (a.depth + b.depth) / 2;
            const color = row.color;
            prims.push({ depth, draw: (ctx) => { ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); } });
          }
          prev = p;
        }
      } else if (row.kind === 'point' && Array.isArray(row.value)) {
        const [x, y, z] = row.value;
        if ([x, y, z].every(isFinite)) {
          const p = this._project([x, y, z], W, H);
          prims.push({
            depth: p.depth,
            draw: (ctx) => {
              ctx.fillStyle = row.color;
              ctx.beginPath();
              ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = row.color;
              ctx.font = '12px system-ui, sans-serif';
              ctx.fillText(row.label || '(' + x.toFixed(2) + ', ' + y.toFixed(2) + ', ' + z.toFixed(2) + ')', p.x + 8, p.y - 6);
            }
          });
        }
      } else if (row.kind === 'vector' && Array.isArray(row.value)) {
        const [x, y, z] = row.value;
        if ([x, y, z].every(isFinite)) {
          const a = this._project([0, 0, 0], W, H);
          const b = this._project([x, y, z], W, H);
          const head = 10;
          const dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const ang = Math.atan2(dy, dx);
          prims.push({
            depth: (a.depth + b.depth) / 2,
            draw: (ctx) => {
              ctx.strokeStyle = row.color;
              ctx.fillStyle = row.color;
              ctx.lineWidth = 3;
              ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
              ctx.beginPath();
              ctx.moveTo(b.x, b.y);
              ctx.lineTo(b.x - head * Math.cos(ang - 0.35), b.y - head * Math.sin(ang - 0.35));
              ctx.lineTo(b.x - head * Math.cos(ang + 0.35), b.y - head * Math.sin(ang + 0.35));
              ctx.closePath(); ctx.fill();
              ctx.font = '12px system-ui, sans-serif';
              ctx.fillText(row.label || '[' + x.toFixed(2) + ', ' + y.toFixed(2) + ', ' + z.toFixed(2) + ']', b.x + 8, b.y - 6);
            }
          });
        }
      }
    }

    _hexToRgb(hex) {
      hex = (hex || '#4aa3ff').replace('#', '');
      if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
      const v = parseInt(hex, 16);
      return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }
  }

  global.AxiomGraph3D = Graph3D;
})(typeof window !== 'undefined' ? window : globalThis);
