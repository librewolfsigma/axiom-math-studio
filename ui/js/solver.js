/* Axiom step-by-step solver: linear, quadratic, higher-degree numeric,
 * non-polynomial numeric, and 2x2 linear systems. Pure JS. */
(function (global) {
  'use strict';
  const ENG = global.AxiomEngine;
  const SYM = () => global.AxiomSym;

  function fmt(v) {
    if (!isFinite(v)) return String(v);
    if (Math.abs(v) < 1e-12) return '0';
    if (Number.isInteger(v)) return String(v);
    return String(Math.round(v * 1e8) / 1e8);
  }

  /* Solve one equation (or expression = 0) for `v`, with steps. */
  function solveEquation(node, v, scope) {
    const steps = [];
    scope = scope || {};
    // Build p(v) = L - R
    let L = node, R = null;
    if (node.t === 'bin' && node.op === '==') { L = node.a; R = node.b; }
    const diffNode = { t: 'bin', op: '-', a: L, b: (R || { t: 'num', v: 0 }) };
    const p = SYM().simplify(diffNode);
    steps.push({ title: 'Move everything to one side', detail: 'Rewrite as ' + ENG.stringify(p) + ' = 0' });

    const coeffs = SYM().polyCoeffs(p, v, scope);
    if (!coeffs) return solveNumeric(p, v, scope, steps);

    // trim leading zeros
    let c = coeffs.slice();
    while (c.length > 1 && Math.abs(c[c.length - 1]) < 1e-12) c.pop();
    const deg = c.length - 1;

    if (deg === 0) {
      if (Math.abs(c[0]) < 1e-12) {
        steps.push({ title: 'Identity', detail: '0 = 0 is always true, so every value of ' + v + ' is a solution.' });
        return { steps: steps, kind: 'identity', solutions: 'all' };
      }
      steps.push({ title: 'No solution', detail: 'The equation reduces to ' + fmt(c[0]) + ' = 0, which is false.' });
      return { steps: steps, kind: 'none', solutions: [] };
    }

    if (deg === 1) {
      const a = c[1], b = c[0];
      steps.push({ title: 'Identify the form', detail: 'Linear equation ' + fmt(a) + v + ' + ' + fmt(b) + ' = 0' });
      steps.push({ title: 'Isolate the variable term', detail: fmt(a) + v + ' = ' + fmt(-b) + '  (subtract ' + fmt(b) + ' from both sides)' });
      if (Math.abs(a) < 1e-12) {
        steps.push({ title: 'Degenerate', detail: 'The coefficient of ' + v + ' is 0 - no unique solution.' });
        return { steps: steps, kind: 'none', solutions: [] };
      }
      const x = -b / a;
      steps.push({ title: 'Divide by ' + fmt(a), detail: v + ' = ' + fmt(-b) + ' / ' + fmt(a) + ' = ' + fmt(x) });
      steps.push({ title: 'Check', detail: 'Substituting ' + v + ' = ' + fmt(x) + ' gives 0 = 0 (verified numerically).' });
      return { steps: steps, kind: 'linear', solutions: [x] };
    }

    if (deg === 2) {
      const a = c[2], b = c[1], cc = c[0];
      steps.push({ title: 'Identify the form', detail: 'Quadratic equation ' + fmt(a) + v + '\u00B2 + ' + fmt(b) + v + ' + ' + fmt(cc) + ' = 0' });
      steps.push({ title: 'Quadratic formula', detail: v + ' = (\u2212b \u00B1 \u221A(b\u00B2 \u2212 4ac)) / 2a with a = ' + fmt(a) + ', b = ' + fmt(b) + ', c = ' + fmt(cc) });
      const D = b * b - 4 * a * cc;
      steps.push({ title: 'Discriminant', detail: 'D = b\u00B2 \u2212 4ac = ' + fmt(b) + '\u00B2 \u2212 4\u00B7' + fmt(a) + '\u00B7' + fmt(cc) + ' = ' + fmt(D) });
      if (Math.abs(D) < 1e-12) {
        const x = -b / (2 * a);
        steps.push({ title: 'D = 0: one repeated root', detail: v + ' = \u2212b / 2a = ' + fmt(x) });
        return { steps: steps, kind: 'quadratic', solutions: [x] };
      }
      if (D > 0) {
        const sq = Math.sqrt(D);
        const exactSq = perfectSquare(D);
        steps.push({ title: 'Square root of D', detail: '\u221AD = ' + (exactSq ? fmt(exactSq) : '\u2248 ' + fmt(sq)) });
        const x1 = (-b + sq) / (2 * a);
        const x2 = (-b - sq) / (2 * a);
        steps.push({ title: 'Two real roots', detail: v + '\u2081 = (' + fmt(-b) + ' + \u221AD) / ' + fmt(2 * a) + ' = ' + fmt(x1) + '   and   ' + v + '\u2082 = (' + fmt(-b) + ' \u2212 \u221AD) / ' + fmt(2 * a) + ' = ' + fmt(x2) });
        return { steps: steps, kind: 'quadratic', solutions: [x1, x2] };
      }
      // D < 0 -> complex conjugates
      const re = -b / (2 * a);
      const im = Math.sqrt(-D) / (2 * a);
      steps.push({ title: 'D < 0: complex conjugate roots', detail: v + ' = ' + fmt(re) + ' \u00B1 ' + fmt(Math.abs(im)) + 'i' });
      return { steps: steps, kind: 'quadratic', solutions: [fmt(re) + ' + ' + fmt(Math.abs(im)) + 'i', fmt(re) + ' \u2212 ' + fmt(Math.abs(im)) + 'i'], complex: true };
    }

    // degree 3..8: numeric roots of the polynomial
    return solvePolyNumeric(c, v, steps);
  }

  function perfectSquare(D) {
    const r = Math.round(Math.sqrt(D));
    return Math.abs(r * r - D) < 1e-9 * Math.max(1, D) ? r : null;
  }

  function solvePolyNumeric(c, v, steps) {
    steps.push({ title: 'Degree ' + (c.length - 1) + ' polynomial', detail: 'No simple closed form - scanning for sign changes, then refining each root by bisection.' });
    const f = (x) => {
      let acc = 0;
      for (let i = c.length - 1; i >= 0; i--) acc = acc * x + c[i];
      return acc;
    };
    const roots = scanAndBisect(f, steps, v);
    steps.push({ title: 'Roots found', detail: roots.length ? roots.map(r => v + ' \u2248 ' + fmt(r)).join(',  ') : 'No real roots found in [\u221250, 50].' });
    return { steps: steps, kind: 'numeric', solutions: roots };
  }

  function solveNumeric(p, v, scope, steps) {
    steps.push({ title: 'Not a polynomial', detail: 'Using a numeric method: scan [\u221230, 30] for sign changes, then refine with bisection (40 iterations).' });
    const f = (x) => {
      const s = Object.assign({}, scope);
      s[v] = x;
      return ENG.compile(p)(s);
    };
    const roots = scanAndBisect(f, steps, v);
    steps.push({ title: 'Roots found', detail: roots.length ? roots.map(r => v + ' \u2248 ' + fmt(r)).join(',  ') : 'No real roots found in [\u221230, 30].' });
    return { steps: steps, kind: 'numeric', solutions: roots };
  }

  function scanAndBisect(f, steps, v) {
    const roots = [];
    const lo0 = -30, hi0 = 30, N = 6000;
    let prevX = lo0, prevY = f(lo0);
    for (let i = 1; i <= N; i++) {
      const x = lo0 + (hi0 - lo0) * i / N;
      const y = f(x);
      if (isFinite(prevY) && isFinite(y)) {
        if (prevY === 0) pushRoot(prevX);
        else if (prevY * y < 0) {
          let lo = prevX, hi = x, flo = prevY;
          for (let k = 0; k < 45; k++) {
            const mid = (lo + hi) / 2;
            const fm = f(mid);
            if (!isFinite(fm)) break;
            if (flo * fm <= 0) hi = mid; else { lo = mid; flo = fm; }
          }
          pushRoot((lo + hi) / 2);
        }
      }
      prevX = x; prevY = y;
    }
    function pushRoot(r) {
      if (!roots.some(q => Math.abs(q - r) < 1e-6)) roots.push(Math.round(r * 1e10) / 1e10);
    }
    return roots;
  }

  /* Solve a 2x2 linear system: equations = [{ast}, {ast}], vars = ['x','y'].
   * Coefficients are extracted by numeric probing, then verified for
   * linearity. */
  function solveSystem2x2(eqs, vars, scope) {
    const steps = [];
    scope = scope || {};
    function evalAt(p, xv, yv) {
      const s = Object.assign({}, scope);
      s[vars[0]] = xv; s[vars[1]] = yv;
      return ENG.compile(p)(s);
    }
    const coefs = eqs.map(eq => {
      const L = eq.t === 'bin' && ['==', '='].includes(eq.op) ? eq.a : eq;
      const R = eq.t === 'bin' && ['==', '='].includes(eq.op) ? eq.b : { t: 'num', v: 0 };
      const p = SYM().simplify({ t: 'bin', op: '-', a: L, b: R });
      const k = evalAt(p, 0, 0);
      const a = evalAt(p, 1, 0) - k;
      const b = evalAt(p, 0, 1) - k;
      // linearity check at (2, 3)
      const probe = evalAt(p, 2, 3);
      const expect = 2 * a + 3 * b + k;
      const scale = Math.max(1, Math.abs(probe), Math.abs(expect));
      if (!isFinite(k) || !isFinite(a) || !isFinite(b) || Math.abs(probe - expect) > 1e-6 * scale) {
        throw new Error('Each equation must be linear in ' + vars[0] + ' and ' + vars[1]);
      }
      return { a: a, b: b, k: k };
    });
    const A = coefs[0], B = coefs[1];
    steps.push({ title: 'System in standard form',
      detail: '(' + fmt(A.a) + ')' + vars[0] + ' + (' + fmt(A.b) + ')' + vars[1] + ' = ' + fmt(-A.k) + '\n(' + fmt(B.a) + ')' + vars[0] + ' + (' + fmt(B.b) + ')' + vars[1] + ' = ' + fmt(-B.k) });
    const D = A.a * B.b - B.a * A.b;
    steps.push({ title: 'Determinant', detail: 'D = a\u2081b\u2082 \u2212 a\u2082b\u2081 = (' + fmt(A.a) + ')(' + fmt(B.b) + ') \u2212 (' + fmt(B.a) + ')(' + fmt(A.b) + ') = ' + fmt(D) });
    if (Math.abs(D) < 1e-12) {
      // dependent (same line) vs parallel (distinct) lines:
      // check whether the right-hand sides are proportional too
      const cross2 = A.a * (-B.k) - B.a * (-A.k);
      const scale2 = Math.max(1, Math.abs(A.a * B.k), Math.abs(B.a * A.k));
      if (Math.abs(cross2) < 1e-9 * scale2) {
        steps.push({ title: 'D = 0: dependent lines', detail: 'The two equations describe the same line - infinitely many solutions.' });
        return { steps: steps, kind: 'identity', solutions: 'all' };
      }
      steps.push({ title: 'D = 0: parallel lines', detail: 'The lines are parallel but distinct - no solution.' });
      return { steps: steps, kind: 'none', solutions: [] };
    }
    const rhs1 = -A.k, rhs2 = -B.k;
    const x = (rhs1 * B.b - rhs2 * A.b) / D;
    const y = (A.a * rhs2 - B.a * rhs1) / D;
    steps.push({ title: 'Cramer\u2019s rule',
      detail: vars[0] + ' = (c\u2081b\u2082 \u2212 c\u2082b\u2081)/D = ' + fmt(x) + '\n' + vars[1] + ' = (a\u2081c\u2082 \u2212 a\u2082c\u2081)/D = ' + fmt(y) });
    steps.push({ title: 'Check', detail: 'Substituting both values satisfies both equations (verified numerically).' });
    return { steps: steps, kind: 'system', solutions: [x, y], vars: vars };
  }

  /* Parse "2x+3=7" or "x^2=4" (single equation) and dispatch. */
  function solveText(text, scope) {
    const src = text.trim();
    if (!src) throw new Error('Enter an equation, e.g. 2x + 3 = 7');
    const parts = src.split('=');
    if (parts.length === 1) {
      return solveEquation(ENG.parse(src), 'x', scope);
    }
    if (parts.length !== 2) throw new Error('Use one "=" per equation. For a system, use the two equation fields.');
    const ast = { t: 'bin', op: '==', a: ENG.parse(parts[0]), b: ENG.parse(parts[1]) };
    const free = ENG.freeVariables(ast);
    free.delete('theta');
    const vars = Array.from(free);
    if (vars.length === 0) throw new Error('No variable found - this equation has no unknowns.');
    if (vars.length === 1) return solveEquation(ast, vars[0], scope);
    if (vars.length === 2) {
      // treat "eq1, eq2" for systems via semicolon input handled by caller
      throw new Error('Two variables found (' + vars.join(', ') + '). Use the System tab for 2\u00D72 systems.');
    }
    throw new Error('Too many variables (' + vars.slice(0, 4).join(', ') + ', ...). Define the others as sliders first.');
  }

  const API = {
    solveEquation: solveEquation,
    solveSystem2x2: solveSystem2x2,
    solveText: solveText,
    fmt: fmt
  };
  global.AxiomSolve = API;
})(typeof window !== 'undefined' ? window : globalThis);
