/* Axiom application controller: expression list, classification, sliders,
 * tabs (2D / 3D / Solve / Reference / Classroom / Settings), exam mode,
 * offline saving, keypad, autocomplete. */
(function () {
  'use strict';
  const ENG = window.AxiomEngine;
  const FUNCS = window.AxiomFuncs;
  const SYM = window.AxiomSym;
  const SOLVE = window.AxiomSolve;

  const PALETTE = ['#4aa3ff', '#ff6b6b', '#51cf66', '#b197fc', '#ffa94d', '#66d9e8', '#f783ac', '#ffd43b'];
  const STORE_KEY = 'axiom.workspace.v1';
  const SETTINGS_KEY = 'axiom.settings.v1';

  /* ---------------- state ---------------- */
  const state = {
    rows: [],          // {id, text, color, visible, kind, ast, fn, error, slider, result, label}
    settings: {
      theme: 'dark', angleUnit: 'rad', grid: true, minorGrid: true, axisLabels: true,
      thetaMax: 2 * Math.PI, tMin: 0, tMax: 2 * Math.PI, t3Min: 0, t3Max: 4 * Math.PI,
      autosave: true,
      p3: 'perspective', density: 24, shading: true, planes: true, autoRotate: 0, domain3: 5
    },
    exam: { active: false, startedAt: null, log: [] },
    activeTab: 'graph2d'
  };

  const isTauri = !!(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
  const tauriInvoke = isTauri ? window.__TAURI__.core.invoke : null;

  let uid = 1;
  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  /* ---------------- expression classification ----------------
   * Returns a row descriptor from text. Kinds:
   *  slider      a = 2.5          (auto slider)
   *  funcdef     f(x) = x^2
   *  explicit    y = x^2   |  x^2
   *  implicit    x^2 + y^2 = 25
   *  inequality  y < x^2
   *  polar       r = sin(3θ)
   *  parametric  (cos(t), sin(t))
   *  point       (2, 3)
   *  vector      [1, 2] / [1, 2, 3]
   *  value       2 + 3 (shows result)
   */
  function classify(text, scope) {
    const src = text.trim();
    if (!src) return { kind: 'empty' };
    const ast = ENG.parse(src);

    if (ast.t === 'bin' && ast.op === '==' && ast.a.t === 'var' && !FUNCS.isFunction(ast.a.n)) {
      const name = ast.a.n;
      // r = f(theta) -> polar plot takes precedence over variable definition
      if (name === 'r') {
        return { kind: 'polar', fn: ENG.compile(ast.b) };
      }
      // a = expr -> slider when RHS is a plain number, else definition
      if (ast.b.t === 'num') return { kind: 'slider', name: name, value: ast.b.v, min: -10, max: 10, step: 0.1 };
      const free = ENG.freeVariables(ast.b);
      free.delete(name);
      if (free.size === 0) return { kind: 'value-def', name: name, ast: ast.b, error: null };
      return { kind: 'var-def', name: name, ast: ast.b, free: Array.from(free) };
    }

    if (ast.t === 'bin' && ast.op === '==' && ast.a.t === 'call' && ast.a.n.length === 1 && ast.a.args.length === 1) {
      // f(x) = ...  function definition
      const argName = ast.a.args[0].n;
      return { kind: 'funcdef', name: ast.a.n, arg: argName, ast: ast.b };
    }

    if (ast.t === 'bin' && ['==', '!=', '<', '>', '<=', '>='].includes(ast.op) && ast.a.t === 'var' && ast.a.n === 'r') {
      return { kind: 'polar', fn: ENG.compile(ast.b) };
    }
    if (ast.t === 'bin' && ['==', '!=', '<', '>', '<=', '>='].includes(ast.op)) {
      const free = ENG.freeVariables(ast);
      if (free.has('x') || free.has('y')) {
        const L = ENG.compile(ast.a), R = ENG.compile(ast.b);
        const op = ast.op;
        return {
          kind: op === '==' ? 'implicit' : 'inequality',
          fn: (s) => L(s) - R(s),
          test: op === '<' ? (d => d < 0) : op === '>' ? (d => d > 0) : op === '<=' ? (d => d <= 0) : op === '>=' ? (d => d >= 0) : (d => Math.abs(d) < 1e-9)
        };
      }
    }

    if (ast.t === 'vec' && (ast.items.length === 2 || ast.items.length === 3)) {
      const free = ENG.freeVariables(ast);
      if (free.size === 0) {
        const val = ENG.compile(ast)(scope);
        return { kind: val.length === 3 ? 'vector3d' : 'vector', value: val };
      }
      return { kind: 'vector', fn: ENG.compile(ast), free: Array.from(free) };
    }

    // tuple (x(t), y(t)) or point (a, b): detect by re-parsing "(...)" content
    const tupleMatch = /^\((.+)\)$/.exec(src);
    if (tupleMatch) {
      const inner = tupleMatch[1];
      let parts, ok = false;
      try {
        // split on top-level comma
        let depth = 0, cut = -1;
        for (let i = 0; i < inner.length; i++) {
          const ch = inner[i];
          if ('(['.includes(ch)) depth++;
          else if (')]'.includes(ch)) depth--;
          else if (ch === ',' && depth === 0) { cut = i; break; }
        }
        if (cut >= 0) {
          parts = [inner.slice(0, cut), inner.slice(cut + 1)];
          ok = true;
        }
      } catch (err) { }
      if (ok) {
        const a1 = ENG.parse(parts[0]), a2 = ENG.parse(parts[1]);
        const free = new Set([...ENG.freeVariables(a1), ...ENG.freeVariables(a2)]);
        if (free.has('t')) {
          const c1 = ENG.compile(a1), c2 = ENG.compile(a2);
          return { kind: 'parametric', fn: (s) => [c1(s), c2(s)] };
        }
        if (free.size === 0) {
          const val = [ENG.compile(a1)(scope), ENG.compile(a2)(scope)];
          return { kind: 'point', value: val };
        }
        if (free.has('x') && !free.has('y')) {
          // point with slider x-coordinate
          const c1 = ENG.compile(a1), c2 = ENG.compile(a2);
          return { kind: 'point', fn: (s) => [c1(s), c2(s)] };
        }
      }
    }

    const free = ENG.freeVariables(ast);
    if (free.size === 0) {
      const val = ENG.compile(ast)(scope);
      return { kind: 'value', value: val };
    }
    if (free.has('x')) {
      return { kind: 'explicit', fn: ENG.compile(ast) };
    }
    if (free.has('theta')) {
      return { kind: 'polar', fn: ENG.compile(ast) };
    }
    if (free.has('t') && free.size === 1) {
      return { kind: 'parametric-t', fn: ENG.compile(ast) };
    }
    // unknown free variables -> suggest sliders
    return { kind: 'needs-sliders', free: Array.from(free) };
  }

  /* Build row.fn / row.display according to kind. */
  function compileRow(row, scope) {
    row.error = null; row.result = null; row.fn = null; row.value = null;
    let cl;
    try { cl = classify(row.text, scope); }
    catch (err) { row.error = err.message; row.kind = 'error'; return; }
    row.kind = cl.kind;
    Object.assign(row, cl);
    try {
      if (cl.kind === 'value' || cl.kind === 'point' || cl.kind === 'vector' || cl.kind === 'vector3d') {
        row.result = cl.value;
        if (cl.kind === 'value') row.value = cl.value;
      } else if (cl.kind === 'value-def') {
        row.result = ENG.compile(cl.ast)(scope);
        scope[cl.name] = row.result;
      } else if (cl.kind === 'funcdef') {
        const body = ENG.compile(cl.ast);
        scope[cl.name] = function (x) {
          const s = Object.create(scope);
          s[cl.arg] = x;
          return body(s);
        };
      } else if (cl.kind === 'slider') {
        if (typeof row._sliderValue === 'number') row.value = row._sliderValue;
        scope[cl.name] = row.value;
      } else if (cl.kind === 'var-def') {
        scope[cl.name] = ENG.compile(cl.ast)(scope);
      }
    } catch (err) {
      row.error = err.message;
    }
  }

  /* Recompute all rows: two passes in order so forward references resolve. */
  function recompute() {
    const scope = {};
    for (let pass = 0; pass < 2; pass++) {
      for (const row of state.rows) compileRow(row, scope);
    }
    for (const row of state.rows) {
      if (row.kind === 'slider') {
        if (row.min === undefined) { row.min = -10; row.max = 10; row.step = 0.1; }
        row.value = scope[row.name];
      }
    }
    return scope;
  }

  /* ---------------- graph providers ---------------- */
  let graph2d = null, graph3d = null;

  function provider2d() {
    const scope = recompute();
    const kinds2d = ['explicit', 'implicit', 'inequality', 'polar', 'parametric', 'point', 'vector'];
    return state.rows.filter(r => r.visible && !r.error && kinds2d.includes(r.kind)).map(r => {
      if (r.kind === 'explicit') return { kind: 'explicit', fn: r.fn, color: r.color, visible: true, scope: scope, label: r.text };
      if (r.kind === 'implicit') return { kind: 'implicit', fn: r.fn, color: r.color, visible: true, scope: scope, label: r.text };
      if (r.kind === 'inequality') return { kind: 'inequality', fn: r.fn, color: r.color, visible: true, scope: scope, test: r.test, label: r.text };
      if (r.kind === 'polar') return { kind: 'polar', fn: r.fn, color: r.color, visible: true, scope: scope, label: r.text };
      if (r.kind === 'parametric') return { kind: 'parametric', fn: r.fn, color: r.color, visible: true, scope: scope, label: r.text };
      if (r.kind === 'point') return { kind: 'point', value: r.value || (r.fn && r.fn(scope)), color: r.color, visible: true, scope: scope, label: r.text };
      if (r.kind === 'vector') return { kind: 'vector', value: r.value || (r.fn && r.fn(scope)), color: r.color, visible: true, scope: scope, label: r.text };
      return null;
    }).filter(Boolean);
  }

  function provider3d() {
    const scope = recompute();
    const out = [];
    for (const r of state.rows) {
      if (!r.visible || r.error) continue;
      if (r.kind === 'explicit' && r.fn) {
        out.push({ kind: 'surface', fn: r.fn, color: r.color, visible: true, scope: scope });
      } else if (r.kind === 'vector3d' && r.value) {
        out.push({ kind: 'vector', value: r.value, color: r.color, visible: true, scope: scope, label: r.text });
      } else if (r.kind === 'parametric' && r.fn) {
        // 2-tuple parametric in 3D tab: treat as curve (x(t), y(t), fixed z=0)? skip
      }
    }
    // 3D parametric curves: rows written as (x(t), y(t), z(t))
    for (const r of state.rows) {
      if (!r.visible || r.error) continue;
      const m = /^\((.+)\)$/.exec(r.text.trim());
      if (m) {
        const parts = splitTop(m[1]);
        if (parts.length === 3) {
          const fns = parts.map(p => { try { return ENG.compile(ENG.parse(p)); } catch (err) { return null; } });
          if (fns.every(Boolean)) {
            out.push({
              kind: 'curve', color: r.color, visible: true, scope: scope,
              fn: (s) => {
                s.t = s.t;
                return [fns[0](s), fns[1](s), fns[2](s)];
              }
            });
          }
        }
        if (parts.length === 1 || parts.length === 3) { /* handled */ }
      }
      // bare 3D vectors [a,b,c] handled above via vector3d
    }
    return out;
  }

  function splitTop(str) {
    const parts = [];
    let depth = 0, cur = '';
    for (const ch of str) {
      if ('(['.includes(ch)) depth++;
      if (')]'.includes(ch)) depth--;
      if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; }
      else cur += ch;
    }
    if (cur.trim()) parts.push(cur);
    return parts.map(s => s.trim());
  }

  /* ---------------- DOM rendering ---------------- */
  function renderRows() {
    const list = $('#rowList');
    list.innerHTML = '';
    state.rows.forEach((row, idx) => {
      const el = document.createElement('div');
      el.className = 'expr-row' + (row.error ? ' has-error' : '');
      el.dataset.id = row.id;

      const swatch = document.createElement('button');
      swatch.className = 'swatch';
      swatch.style.background = row.color;
      swatch.title = 'Change color';
      swatch.addEventListener('click', () => {
        row.color = PALETTE[(PALETTE.indexOf(row.color) + 1) % PALETTE.length];
        renderRows(); scheduleGraphs(); save();
      });

      const main = document.createElement('div');
      main.className = 'expr-main';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'expr-input';
      input.value = row.text;
      input.placeholder = idx === 0 ? 'Type an expression, e.g.  x^2  or  sin(x)' : 'Another one...';
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('spellcheck', 'false');
      input.addEventListener('input', () => {
        row.text = input.value;
        updateRowLive(row, el);
        scheduleGraphs();
        scheduleSave();
        if (state.exam.active) logExam('edit: ' + row.text.slice(0, 40));
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { addRow('', true); focusLastInput(); }
      });
      attachAutocomplete(input);
      main.appendChild(input);

      const meta = document.createElement('div');
      meta.className = 'expr-meta';
      buildMeta(row, meta);
      main.appendChild(meta);
      el.appendChild(swatch);
      el.appendChild(main);

      const eye = document.createElement('button');
      eye.className = 'icon-btn' + (row.visible ? '' : ' dim');
      eye.title = 'Show/hide';
      eye.textContent = row.visible ? '\u{1F441}' : '\u2014';
      eye.addEventListener('click', () => { row.visible = !row.visible; renderRows(); scheduleGraphs(); save(); });
      el.appendChild(eye);

      const del = document.createElement('button');
      del.className = 'icon-btn dim';
      del.title = 'Delete';
      del.textContent = '\u00D7';
      del.addEventListener('click', () => {
        state.rows.splice(idx, 1);
        renderRows(); scheduleGraphs(); save();
        if (state.exam.active) logExam('delete row');
      });
      el.appendChild(del);

      list.appendChild(el);
    });
  }

  function buildMeta(row, meta) {
    meta.classList.remove('error-text', 'result-text');
    if (row.error) {
      meta.classList.add('error-text');
      meta.textContent = row.error;
    } else if (row.kind === 'slider') {
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = row.min; slider.max = row.max; slider.step = row.step;
      slider.value = row.value;
      const valLabel = document.createElement('span');
      valLabel.className = 'slider-val';
      valLabel.textContent = formatNum(row.value);
      slider.addEventListener('input', () => {
        row.value = parseFloat(slider.value);
        row._sliderValue = row.value;
        valLabel.textContent = formatNum(row.value);
        scheduleGraphs(); scheduleSave();
      });
      meta.appendChild(slider);
      meta.appendChild(valLabel);
    } else if ((row.kind === 'value' || row.kind === 'value-def' || row.kind === 'var-def') && row.result !== null && row.result !== undefined) {
      meta.classList.add('result-text');
      meta.textContent = '= ' + formatNum(row.result);
    } else if (row.kind === 'needs-sliders') {
      meta.textContent = 'Unknown: ' + row.free.join(', ') + '  ';
      row.free.forEach((name, i) => {
        const b = document.createElement('button');
        b.className = 'chip';
        b.textContent = 'add slider ' + name;
        b.addEventListener('click', () => {
          const at = state.rows.indexOf(row) + 1;
          state.rows.splice(at, 0, { id: uid++, text: name + ' = 1', color: PALETTE[(state.rows.length) % PALETTE.length], visible: true });
          refreshAll();
        });
        meta.appendChild(b);
        if (i < row.free.length - 1) meta.appendChild(document.createTextNode(' '));
      });
    } else {
      const labels = {
        explicit: 'y = f(x)', implicit: 'implicit curve F(x, y) = 0', inequality: 'shaded region',
        polar: 'polar r(\u03B8)', parametric: 'parametric curve (x(t), y(t))', point: 'point',
        vector: '2D vector', vector3d: '3D vector (see 3D tab)', funcdef: 'function definition',
        value: 'value', 'value-def': 'constant', 'var-def': 'expression', empty: ''
      };
      meta.textContent = labels[row.kind] || '';
    }
  }

  /* Live update while typing: refresh only the meta line so the input keeps
   * focus and caret position. */
  function updateRowLive(row) {
    recompute();
    const el = document.querySelector('.expr-row[data-id="' + row.id + '"]');
    if (!el) return;
    el.classList.toggle('has-error', !!row.error);
    const meta = el.querySelector('.expr-meta');
    meta.innerHTML = '';
    buildMeta(row, meta);
  }

  function formatNum(v) {
    if (typeof v === 'number') {
      if (Number.isInteger(v)) return String(v);
      return String(Math.round(v * 1e8) / 1e8);
    }
    return String(v);
  }

  function addRow(text, silent) {
    const color = PALETTE[state.rows.length % PALETTE.length];
    const row = { id: uid++, text: text, color: color, visible: true };
    state.rows.push(row);
    recompute();
    renderRows();
    scheduleGraphs();
    if (!silent) save();
    if (state.exam.active && text) logExam('add: ' + text.slice(0, 40));
    return row;
  }

  function focusLastInput() {
    const inputs = $$('.expr-input');
    if (inputs.length) inputs[inputs.length - 1].focus();
  }

  /* ---------------- autocomplete ---------------- */
  function attachAutocomplete(input) {
    const box = document.createElement('div');
    box.className = 'autocomplete';
    let items = [];
    input.addEventListener('input', () => {
      const caret = input.selectionStart;
      const before = input.value.slice(0, caret);
      const m = /([A-Za-z_][A-Za-z_0-9]*)$/.exec(before);
      if (!m) { box.remove(); return; }
      const prefix = m[1].toLowerCase();
      if (prefix.length < 2) { box.remove(); return; }
      items = FUNCS.funcNames().filter(n => n.startsWith(prefix)).slice(0, 6);
      if (!items.length) { box.remove(); return; }
      box.innerHTML = '';
      items.forEach(name => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = FUNCS.registry[name].sig;
        b.addEventListener('mousedown', (e) => {
          e.preventDefault();
          const start = caret - prefix.length;
          input.value = input.value.slice(0, start) + name + '(' + input.value.slice(caret);
          input.selectionStart = input.selectionEnd = start + name.length + 1;
          input.dispatchEvent(new Event('input'));
          input.focus();
          box.remove();
        });
        box.appendChild(b);
      });
      input.parentElement.appendChild(box);
    });
    input.addEventListener('blur', () => setTimeout(() => box.remove(), 150));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') box.remove();
    });
  }

  /* ---------------- graphs ---------------- */
  let graphTimer = null;
  function scheduleGraphs() {
    if (graphTimer) return;
    graphTimer = setTimeout(() => {
      graphTimer = null;
      if (graph2d) graph2d.draw();
      if (graph3d) graph3d.draw();
    }, 30);
  }

  function scheduleSave() {
    if (!state.settings.autosave || state.exam.active) return;
    clearTimeout(scheduleSave._t);
    scheduleSave._t = setTimeout(save, 400);
  }

  function save() {
    try {
      const payload = JSON.stringify({ v: 1, rows: state.rows.map(r => ({ text: r.text, color: r.color, visible: r.visible })) });
      localStorage.setItem(STORE_KEY, payload);
      $('#saveStatus').textContent = 'Saved';
      setTimeout(() => { const el = $('#saveStatus'); if (el) el.textContent = ''; }, 1500);
    } catch (err) { }
  }

  function restore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data.rows || !data.rows.length) return false;
      state.rows = data.rows.map(r => ({ id: uid++, text: r.text, color: r.color || PALETTE[0], visible: r.visible !== false }));
      return true;
    } catch (err) { return false; }
  }

  /* ---------------- tabs ---------------- */
  function switchTab(tab) {
    state.activeTab = tab;
    $$('.tab-page').forEach(p => p.classList.toggle('active', p.id === 'page-' + tab));
    $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    if (tab === 'graph2d' && graph2d) { graph2d.resize(); }
    if (tab === 'graph3d' && graph3d) { graph3d.resize(); graph3d.draw(); }
  }

  /* ---------------- Solve tab ---------------- */
  function runSolve(kind) {
    const out = $('#solveOut');
    out.innerHTML = '';
    const showSteps = (steps, sol) => {
      const wrap = document.createElement('div');
      wrap.className = 'steps';
      steps.forEach((st, i) => {
        const item = document.createElement('div');
        item.className = 'step';
        const title = document.createElement('div');
        title.className = 'step-title';
        title.textContent = (i + 1) + '. ' + st.title;
        const detail = document.createElement('div');
        detail.className = 'step-detail';
        detail.textContent = st.detail;
        item.appendChild(title); item.appendChild(detail);
        wrap.appendChild(item);
      });
      if (sol && sol !== 'all') {
        const solEl = document.createElement('div');
        solEl.className = 'solution';
        solEl.textContent = 'Solution: ' + (Array.isArray(sol) ? sol.map(s => typeof s === 'number' ? formatNum(s) : s).join(',   ') : sol);
        wrap.appendChild(solEl);
      }
      out.appendChild(wrap);
    };

    try {
      if (kind === 'equation') {
        const res = SOLVE.solveText($('#solveInput').value, currentScope());
        showSteps(res.steps, res.solutions);
      } else if (kind === 'system') {
        const eqs = splitTop($('#sysInput').value).map(s => ENG.parse(s));
        const res = SOLVE.solveSystem2x2(eqs, ['x', 'y'], currentScope());
        showSteps(res.steps, res.vars[0] + ' = ' + formatNum(res.solutions[0]) + ',  ' + res.vars[1] + ' = ' + formatNum(res.solutions[1]));
      } else if (kind === 'derivative') {
        const ast = ENG.parse($('#derivInput').value);
        const res = SYM.differentiate(ast, 'x');
        const wrap = document.createElement('div');
        wrap.className = 'steps';
        const final = document.createElement('div');
        final.className = 'solution';
        final.textContent = 'd/dx = ' + ENG.stringify(res.result);
        res.steps.forEach((st, i) => {
          const item = document.createElement('div');
          item.className = 'step';
          const title = document.createElement('div');
          title.className = 'step-title';
          title.textContent = (i + 1) + '. ' + st.rule;
          const detail = document.createElement('div');
          detail.className = 'step-detail';
          detail.textContent = '\u2192 ' + st.expr;
          item.appendChild(title); item.appendChild(detail);
          wrap.appendChild(item);
        });
        wrap.appendChild(final);
        out.appendChild(wrap);
      } else if (kind === 'integral') {
        const src = $('#integInput').value; // "x^2 from 0 to 1" or "x^2"
        const m = /^(.*?)\s+from\s+([-\d\.pieta\/\s]+)\s+to\s+([-\d\.pieta\/\s]+)$/i.exec(src.trim());
        const body = m ? m[1] : src;
        const a = m ? ENG.evaluate(m[2].trim(), {}) : 0;
        const b = m ? ENG.evaluate(m[3].trim(), {}) : 1;
        const ast = ENG.parse(body);
        const s = Object.assign({}, currentScope());
        const callNode = { t: 'call', n: 'integral', args: [ast, { t: 'num', v: a }, { t: 'num', v: b }] };
        const val = ENG.compile(callNode)(s);
        const wrap = document.createElement('div');
        wrap.className = 'steps';
        const item = document.createElement('div');
        item.className = 'step';
        item.innerHTML = '<div class="step-title">1. Definite integral (Simpson\u2019s rule, n = 1000)</div>' +
          '<div class="step-detail">Integrand: ' + ENG.stringify(ast) + ' from ' + a + ' to ' + b + '</div>';
        wrap.appendChild(item);
        const sol = document.createElement('div');
        sol.className = 'solution';
        sol.textContent = 'Integral \u2248 ' + formatNum(val);
        wrap.appendChild(sol);
        out.appendChild(wrap);
      }
    } catch (err) {
      const errEl = document.createElement('div');
      errEl.className = 'solve-error';
      errEl.textContent = err.message;
      out.appendChild(errEl);
    }
  }

  let scopeCache = {};
  function currentScope() {
    recompute();
    const scope = {};
    for (const r of state.rows) {
      if (r.kind === 'slider') scope[r.name] = r.value;
      if (r.kind === 'value-def' && r.result !== null) scope[r.name] = r.result;
      if (r.kind === 'var-def' && r.result !== null) scope[r.name] = r.result;
      if (r.kind === 'funcdef' && typeof scope[r.name] !== 'function') {
        const body = ENG.compile(r.ast);
        const arg = r.arg, name = r.name;
        scope[name] = (x) => { const s = Object.create(scope); s[arg] = x; return body(s); };
      }
    }
    scope.__angleUnit = state.settings.angleUnit;
    scopeCache = scope;
    return scope;
  }

  /* ---------------- Reference tab ---------------- */
  function renderReference(filter) {
    const wrap = $('#refList');
    wrap.innerHTML = '';
    const byCat = FUNCS.byCategory();
    const f = (filter || '').toLowerCase();
    Object.keys(byCat).forEach(cat => {
      const items = byCat[cat].filter(fn => !f || fn.name.includes(f) || fn.desc.toLowerCase().includes(f));
      if (!items.length) return;
      const h = document.createElement('h3');
      h.textContent = cat;
      wrap.appendChild(h);
      items.forEach(fn => {
        const item = document.createElement('div');
        item.className = 'ref-item';
        const sig = document.createElement('div');
        sig.className = 'ref-sig';
        sig.textContent = fn.sig;
        const desc = document.createElement('div');
        desc.className = 'ref-desc';
        desc.textContent = fn.desc;
        const tryBtn = document.createElement('button');
        tryBtn.className = 'chip';
        tryBtn.textContent = 'try: ' + fn.example;
        tryBtn.addEventListener('click', () => {
          addRow(fn.example);
          switchTab('graph2d');
        });
        item.appendChild(sig); item.appendChild(desc); item.appendChild(tryBtn);
        wrap.appendChild(item);
      });
    });
    if (!wrap.children.length) {
      wrap.innerHTML = '<p class="ref-desc">No matches.</p>';
    }
  }

  /* ---------------- Exam mode ---------------- */
  function logExam(event) {
    state.exam.log.push({ t: Date.now(), event: event });
  }

  function enterExam() {
    state.exam = { active: true, startedAt: Date.now(), log: [] };
    logExam('exam mode entered');
    document.body.classList.add('exam-mode');
    $('#examBanner').classList.add('show');
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => { });
    }
    tickExamTimer();
    state.exam._timer = setInterval(tickExamTimer, 1000);
    save(); // persist the pre-exam state one last time, then freeze autosave
  }

  function tickExamTimer() {
    const el = $('#examTimer');
    if (!el || !state.exam.active) return;
    const s = Math.floor((Date.now() - state.exam.startedAt) / 1000);
    const hh = String(Math.floor(s / 3600)).padStart(2, '0');
    const mm = String(Math.floor(s % 3600 / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    el.textContent = hh + ':' + mm + ':' + ss;
  }

  function exitExam() {
    clearInterval(state.exam._timer);
    state.exam.active = false;
    document.body.classList.remove('exam-mode');
    $('#examBanner').classList.remove('show');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => { });
    const dur = Math.floor((Date.now() - state.exam.startedAt) / 1000);
    showExamReport(dur);
    save();
  }

  function showExamReport(dur) {
    const dlg = $('#examReport');
    const mins = Math.floor(dur / 60), secs = dur % 60;
    $('#examReportBody').textContent =
      'Duration: ' + mins + 'm ' + secs + 's.  Recorded activity: ' +
      (state.exam.log.length ? state.exam.log.length + ' events.' : 'none.') +
      (state.exam.log.length ? '\n\n' + state.exam.log.slice(0, 30).map(e => {
        const t = new Date(e.t).toTimeString().slice(0, 8);
        return t + '  ' + e.event;
      }).join('\n') : '');
    dlg.classList.add('show');
  }

  /* ---------------- export / import / screenshot ---------------- */
  function exportWorkspace() {
    if (state.exam.active) return;
    const payload = JSON.stringify({ v: 1, app: 'axiom', rows: state.rows.map(r => ({ text: r.text, color: r.color, visible: r.visible })), settings: state.settings }, null, 2);
    const name = 'axiom-workspace-' + new Date().toISOString().slice(0, 10) + '.axm';
    if (tauriInvoke) {
      tauriInvoke('save_workspace', { name: name.replace('.axm', ''), contents: payload }).then(p => {
        $('#saveStatus').textContent = 'Saved to ' + p;
      }).catch(err => { $('#saveStatus').textContent = 'Save failed: ' + err; });
    } else {
      const blob = new Blob([payload], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
    }
  }

  function importWorkspace() {
    if (state.exam.active) return;
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.axm,.json,application/json';
    inp.addEventListener('change', () => {
      const file = inp.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          if (!data.rows) throw new Error('Not an Axiom workspace file');
          state.rows = data.rows.map(r => ({ id: uid++, text: r.text, color: r.color || PALETTE[0], visible: r.visible !== false }));
          if (data.settings) Object.assign(state.settings, data.settings);
          refreshAll();
          save();
        } catch (err) {
          alert('Import failed: ' + err.message);
        }
      };
      reader.readAsText(file);
    });
    inp.click();
  }

  function screenshot() {
    const canvas = state.activeTab === 'graph3d' ? $('#canvas3d') : $('#canvas2d');
    canvas.toBlob((blob) => {
      if (!blob) return;
      if (tauriInvoke) {
        const reader = new FileReader();
        reader.onload = () => {
          const b64 = String(reader.result).split(',')[1];
          tauriInvoke('export_file', { name: 'axiom-graph-' + Date.now() + '.png', base64Data: b64 })
            .then(p => { $('#saveStatus').textContent = 'PNG saved: ' + p; })
            .catch(err => { $('#saveStatus').textContent = 'Export failed: ' + err; });
        };
        reader.readAsDataURL(blob);
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'axiom-graph.png';
        a.click();
      }
    });
  }

  /* ---------------- classroom worksheets ---------------- */
  function renderWorksheet() {
    const list = $('#wsTasks');
    list.innerHTML = '';
    const ws = state.worksheet;
    if (!ws || !ws.tasks || !ws.tasks.length) {
      list.innerHTML = '<p class="ref-desc">No worksheet loaded. Paste worksheet JSON on the right and click Load.</p>';
      return;
    }
    ws.tasks.forEach((task, i) => {
      const item = document.createElement('div');
      item.className = 'ws-task' + (ws.done && ws.done[i] ? ' done' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!(ws.done && ws.done[i]);
      cb.addEventListener('change', () => {
        ws.done = ws.done || {};
        ws.done[i] = cb.checked;
        item.classList.toggle('done', cb.checked);
        save();
      });
      const label = document.createElement('label');
      label.textContent = (i + 1) + '. ' + task.prompt;
      const tryBtn = document.createElement('button');
      tryBtn.className = 'chip';
      tryBtn.textContent = 'open: ' + task.expression;
      tryBtn.addEventListener('click', () => { addRow(task.expression); switchTab('graph2d'); });
      item.appendChild(cb); item.appendChild(label); item.appendChild(tryBtn);
      list.appendChild(item);
    });
  }

  function loadWorksheet() {
    try {
      const data = JSON.parse($('#wsJson').value);
      if (!data.tasks) throw new Error('Missing "tasks"');
      state.worksheet = data;
      state.worksheet.done = {};
      renderWorksheet();
      save();
    } catch (err) {
      alert('Worksheet error: ' + err.message);
    }
  }

  /* ---------------- keypad ---------------- */
  const KEYS = [
    ['7', '8', '9', '(', ')', '^'],
    ['4', '5', '6', 'sin(', 'cos(', 'tan('],
    ['1', '2', '3', 'sqrt(', 'pi', 'e'],
    ['0', '.', '=', '+', '-', '*'],
    ['x', 'y', 't', 'theta', '/', '!'],
    ['min(', 'max(', '[', ']', ',', 'abs(']
  ];

  function buildKeypad() {
    const pad = $('#keypad');
    pad.innerHTML = '';
    KEYS.forEach(rowKeys => {
      const rowEl = document.createElement('div');
      rowEl.className = 'keypad-row';
      rowKeys.forEach(k => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'key';
        b.textContent = k;
        b.addEventListener('click', () => insertAtFocus(k));
        rowEl.appendChild(b);
      });
      pad.appendChild(rowEl);
    });
  }

  function insertAtFocus(text) {
    const input = document.activeElement && document.activeElement.classList.contains('expr-input')
      ? document.activeElement : $$('.expr-input').pop();
    if (!input) return;
    const s = input.selectionStart || 0, e = input.selectionEnd || 0;
    input.value = input.value.slice(0, s) + text + input.value.slice(e);
    input.selectionStart = input.selectionEnd = s + text.length;
    input.dispatchEvent(new Event('input'));
    input.focus();
  }

  /* ---------------- settings panel ---------------- */
  function bindSettings() {
    const s = state.settings;
    const bind = (id, key, transform) => {
      const el = $('#' + id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = !!s[key];
      else el.value = s[key];
      el.addEventListener('change', () => {
        s[key] = el.type === 'checkbox' ? el.checked : (transform ? transform(el.value) : el.value);
        applySettings();
        save();
      });
    };
    bind('setTheme', 'theme');
    bind('setAngle', 'angleUnit');
    bind('setGrid', 'grid', v => !!v);
    bind('setMinorGrid', 'minorGrid', v => !!v);
    bind('setAxisLabels', 'axisLabels', v => !!v);
    bind('setThetaMax', 'thetaMax', v => parseFloat(v) || 2 * Math.PI);
    bind('setTMin', 'tMin', v => parseFloat(v) || 0);
    bind('setTMax', 'tMax', v => parseFloat(v));
    bind('setAutosave', 'autosave', v => !!v);
    bind('setP3', 'p3');
    bind('setDensity', 'density', v => parseInt(v) || 24);
    bind('setShading', 'shading', v => !!v);
    bind('setPlanes', 'planes', v => !!v);
    bind('setDomain3', 'domain3', v => parseFloat(v) || 5);
    bind('setAutoRotate', 'autoRotate', v => parseFloat(v) || 0);
  }

  function applySettings() {
    const s = state.settings;
    document.documentElement.dataset.theme = s.theme;
    if (graph2d) {
      graph2d.setSettings({ grid: s.grid, minorGrid: s.minorGrid, axisLabels: s.axisLabels, angleUnit: s.angleUnit, thetaMax: s.thetaMax, tMin: s.tMin, tMax: s.tMax });
    }
    if (graph3d) {
      graph3d.settings.angleUnit = s.angleUnit;
      graph3d.setSettings({ projection: s.p3, density: s.density, shading: s.shading, planes: s.planes, autoRotate: s.autoRotate, domain: s.domain3, tMin: s.t3Min, tMax: s.t3Max });
    }
    scheduleGraphs();
  }

  /* ---------------- boot ---------------- */
  function refreshAll() {
    recompute();
    renderRows();
    scheduleGraphs();
    renderWorksheet();
  }

  function boot() {
    buildKeypad();
    bindSettings();

    // restore settings
    try {
      const rawS = localStorage.getItem(SETTINGS_KEY);
      if (rawS) Object.assign(state.settings, JSON.parse(rawS));
    } catch (err) { }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));

    graph2d = new window.AxiomGraph2D($('#canvas2d'), provider2d);
    graph3d = new window.AxiomGraph3D($('#canvas3d'), provider3d);
    graph3d.settings.angleUnit = state.settings.angleUnit;

    if (!restore()) {
      addRow('sin(x)', true);
      addRow('x^2 / 4 - 2', true);
      addRow('a = 1.5', true);
      addRow('[3, 4]', true);
    }
    refreshAll();
    applySettings();
    graph2d.resize();
    graph3d.resize();

    // autosave settings too
    setInterval(() => localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)), 3000);

    // resize observers
    const ro = new ResizeObserver(() => {
      if (graph2d) graph2d.resize();
      if (graph3d) graph3d.resize();
    });
    ro.observe($('#canvas2d'));
    ro.observe($('#canvas3d'));

    // header buttons
    $$('.tab-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    $('#btnZoomIn').addEventListener('click', () => graph2d.zoomTo(0.8));
    $('#btnZoomOut').addEventListener('click', () => graph2d.zoomTo(1.25));
    $('#btnHome').addEventListener('click', () => graph2d.resetView());
    $('#btnTrace').addEventListener('click', () => {
      graph2d.trace.active = !graph2d.trace.active;
      $('#btnTrace').classList.toggle('active', graph2d.trace.active);
      graph2d.draw();
    });
    $('#btnShot').addEventListener('click', screenshot);
    $('#btnShot3') && $('#btnShot3').addEventListener('click', () => { state.activeTab = 'graph3d'; screenshot(); });
    $('#btn3Home').addEventListener('click', () => { graph3d.resetView(); graph3d.draw(); });
    $('#btnExport').addEventListener('click', exportWorkspace);
    $('#btnImport').addEventListener('click', importWorkspace);
    $('#btnExam').addEventListener('click', enterExam);
    $('#btnExamExit').addEventListener('pointerdown', () => {
      state._holdT = setTimeout(exitExam, 1500);
    });
    ['pointerup', 'pointerleave'].forEach(ev => $('#btnExamExit').addEventListener(ev, () => clearTimeout(state._holdT)));
    $('#examReportClose').addEventListener('click', () => $('#examReport').classList.remove('show'));
    $('#keypadToggle').addEventListener('click', () => $('#keypad').classList.toggle('show'));

    // solve tab
    $('#solveGo').addEventListener('click', () => runSolve('equation'));
    $('#sysGo').addEventListener('click', () => runSolve('system'));
    $('#derivGo').addEventListener('click', () => runSolve('derivative'));
    $('#integGo').addEventListener('click', () => runSolve('integ'));
    $$('#page-solve input').forEach(inp => inp.addEventListener('keydown', e => { if (e.key === 'Enter') { const btn = inp.parentElement.querySelector('button.chip, button.primary'); if (btn) btn.click(); } }));

    // reference
    $('#refSearch').addEventListener('input', e => renderReference(e.target.value));
    renderReference('');

    // classroom
    $('#wsLoad').addEventListener('click', loadWorksheet);
    $('#wsExport').addEventListener('click', () => {
      const data = state.worksheet || { title: 'My worksheet', tasks: [{ prompt: 'Describe the task', expression: 'x^2' }] };
      $('#wsJson').value = JSON.stringify(data, null, 2);
    });
    $('#wsNew').addEventListener('click', () => {
      state.worksheet = { title: 'New worksheet', tasks: [{ prompt: 'Task 1: plot y = x^2 and find its roots', expression: 'x^2' }] };
      $('#wsJson').value = JSON.stringify(state.worksheet, null, 2);
      renderWorksheet();
    });

    // 3D live settings
    $('#setDensity3') && $('#setDensity3').addEventListener('input', e => { graph3d.settings.density = parseInt(e.target.value); graph3d.draw(); });

    // keyboard shortcut: Ctrl+= zoom, Ctrl+0 reset
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key === '0') { graph2d.resetView(); e.preventDefault(); }
    });

    // mobile drawer
    $('#drawerToggle').addEventListener('click', () => {
      $('#sidebar').classList.toggle('open');
    });

    // restore worksheet if present
    try {
      const rawWs = localStorage.getItem('axiom.worksheet.v1');
      if (rawWs) { state.worksheet = JSON.parse(rawWs); renderWorksheet(); }
    } catch (err) { }
    $('#wsLoad').addEventListener('click', () => {
      try { localStorage.setItem('axiom.worksheet.v1', JSON.stringify(state.worksheet)); } catch (err) { }
    });

    save();
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
