/* Axiom symbolic algebra: simplification, symbolic differentiation with
 * human-readable steps, polynomial extraction. Pure JS, testable in Node. */
(function (global) {
  'use strict';
  const ENG = global.AxiomEngine;

  /* ---------------- Simplification ---------------- */
  function isNum(n, v) { return n.t === 'num' && (v === undefined || n.v === v); }

  function simplify(node) {
    if (!node) return node;
    switch (node.t) {
      case 'num': case 'var': return node;
      case 'un': {
        const a = simplify(node.a);
        if (node.op === '-' && a.t === 'num') return ENG.factorial ? { t: 'num', v: -a.v } : a;
        if (node.op === '-' && a.t === 'un' && a.op === '-') return a.a;
        return { t: 'un', op: node.op, a: a };
      }
      case 'vec': return { t: 'vec', items: node.items.map(simplify) };
      case 'call': return { t: 'call', n: node.n, args: node.args.map(simplify) };
      case 'bin': {
        const a = simplify(node.a), b = simplify(node.b);
        return simplifyBin(node.op, a, b);
      }
    }
    return node;
  }

  function simplifyBin(op, a, b) {
    const bothNum = a.t === 'num' && b.t === 'num';
    if (bothNum && op !== '^' && op !== '/' && op !== '%') {
      const r = op === '+' ? a.v + b.v : op === '-' ? a.v - b.v : op === '*' ? a.v * b.v : null;
      if (r !== null && isFinite(r)) return { t: 'num', v: r };
    }
    if (bothNum && op === '^' && (Number.isInteger(b.v) || a.v >= 0)) {
      const r = Math.pow(a.v, b.v);
      if (isFinite(r)) return { t: 'num', v: r };
    }
    if (bothNum && op === '/' && b.v !== 0) {
      const r = a.v / b.v;
      if (isFinite(r)) return { t: 'num', v: r };
    }
    switch (op) {
      case '+':
        if (isNum(a, 0)) return b;
        if (isNum(b, 0)) return a;
        break;
      case '-':
        if (isNum(b, 0)) return a;
        if (isNum(a, 0)) return simplify({ t: 'un', op: '-', a: b });
        break;
      case '*':
        if (isNum(a, 0) || isNum(b, 0)) return { t: 'num', v: 0 };
        if (isNum(a, 1)) return b;
        if (isNum(b, 1)) return a;
        if (isNum(a) && b.t === 'bin' && b.op === '*' && b.a.t === 'num') {
          return simplify({ t: 'bin', op: '*', a: { t: 'bin', op: '*', a: a, b: b.a }, b: b.b });
        }
        break;
      case '/':
        if (isNum(b, 1)) return a;
        if (isNum(a, 0)) return { t: 'num', v: 0 };
        break;
      case '^':
        if (isNum(b, 1)) return a;
        if (isNum(b, 0)) return { t: 'num', v: 1 };
        if (isNum(a, 1)) return { t: 'num', v: 1 };
        break;
    }
    return { t: 'bin', op: op, a: a, b: b };
  }

  /* ---------------- Symbolic differentiation with steps ---------------- */
  // step format: { rule, expr } where expr is the simplified result of that node.
  function differentiate(node, v, steps, depth) {
    depth = depth || 0;
    const push = (rule, result) => {
      if (steps) steps.push({ rule: rule, expr: ENG.stringify(result), depth: depth });
      return result;
    };

    if (node.t === 'num') return push('Derivative of a constant is 0', { t: 'num', v: 0 });
    if (node.t === 'var') {
      if (node.n === v) return push('d/d' + v + ' of ' + v + ' is 1', { t: 'num', v: 1 });
      return push('Derivative of the constant ' + node.n + ' is 0', { t: 'num', v: 0 });
    }
    if (node.t === 'vec') {
      return push('Differentiate each component', { t: 'vec', items: node.items.map(x => differentiate(x, v, steps, depth + 1)) });
    }

    if (node.t === 'un' && node.op === '-') {
      const inner = differentiate(node.a, v, steps, depth + 1);
      return push('Derivative of -u is -(u\u2032)', simplify({ t: 'un', op: '-', a: inner }));
    }
    if (node.t === 'un' && node.op === '!') {
      throw new Error('Symbolic derivative of x! is not supported; use derivative(x!, x0) numerically');
    }

    if (node.t === 'bin') {
      const op = node.op;
      if (op === '+' || op === '-') {
        const da = differentiate(node.a, v, steps, depth + 1);
        const db = differentiate(node.b, v, steps, depth + 1);
        return push('Sum rule: (u \u00B1 v)\u2032 = u\u2032 \u00B1 v\u2032', simplifyBin(op, da, db));
      }
      if (op === '*') {
        // split product into first factor and rest for clarity
        const da = differentiate(node.a, v, steps, depth + 1);
        const db = differentiate(node.b, v, steps, depth + 1);
        const term1 = { t: 'bin', op: '*', a: da, b: node.b };
        const term2 = { t: 'bin', op: '*', a: node.a, b: db };
        const result = simplify({ t: 'bin', op: '+', a: simplify(term1), b: simplify(term2) });
        return push('Product rule: (u\u00B7v)\u2032 = u\u2032\u00B7v + u\u00B7v\u2032', result);
      }
      if (op === '/') {
        const da = differentiate(node.a, v, steps, depth + 1);
        const db = differentiate(node.b, v, steps, depth + 1);
        const num = simplifyBin('-', { t: 'bin', op: '*', a: da, b: node.b }, { t: 'bin', op: '*', a: node.a, b: db });
        const den = { t: 'bin', op: '^', a: node.b, b: { t: 'num', v: 2 } };
        return push('Quotient rule: (u/v)\u2032 = (u\u2032v \u2212 uv\u2032)/v\u00B2', simplify({ t: 'bin', op: '/', a: num, b: den }));
      }
      if (op === '^') {
        const base = node.a, expo = node.b;
        const expoIsConst = isConstIn(expo, v);
        const baseIsConst = isConstIn(base, v);
        if (expoIsConst) {
          const n = expo;
          const db = differentiate(base, v, steps, depth + 1);
          const newExp = simplify({ t: 'bin', op: '-', a: n, b: { t: 'num', v: 1 } });
          const term = simplify({ t: 'bin', op: '*', a: { t: 'bin', op: '*', a: n, b: { t: 'bin', op: '^', a: base, b: newExp } }, b: db });
          return push('Power rule: d/d' + v + '[u^n] = n\u00B7u^(n\u22121)\u00B7u\u2032', term);
        }
        if (baseIsConst) {
          const db = differentiate(expo, v, steps, depth + 1);
          const lnBase = { t: 'call', n: 'ln', args: [base] };
          const term = simplify({ t: 'bin', op: '*', a: { t: 'bin', op: '*', a: node, b: lnBase }, b: db });
          return push('Exponential rule: d/d' + v + '[a^u] = a^u\u00B7ln(a)\u00B7u\u2032', term);
        }
        const db = differentiate(base, v, steps, depth + 1);
        const de = differentiate(expo, v, steps, depth + 1);
        const inner = simplify({ t: 'bin', op: '+',
          a: { t: 'bin', op: '*', a: de, b: { t: 'call', n: 'ln', args: [base] } },
          b: { t: 'bin', op: '/', a: { t: 'bin', op: '*', a: expo, b: db }, b: base } });
        return push('General power rule: (u^v)\u2032 = u^v\u00B7(v\u2032\u00B7ln u + v\u00B7u\u2032/u)',
          simplify({ t: 'bin', op: '*', a: node, b: inner }));
      }
    }

    if (node.t === 'call') {
      const name = node.n;
      const u = node.args[0];
      const du = differentiate(u, v, steps, depth + 1); // chain rule always applies
      const TABLE = {
        sin: u2 => ({ t: 'call', n: 'cos', args: [u2] }),
        cos: u2 => ({ t: 'un', op: '-', a: { t: 'call', n: 'sin', args: [u2] } }),
        tan: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '^', a: { t: 'call', n: 'cos', args: [u2] }, b: { t: 'num', v: 2 } } }),
        exp: u2 => ({ t: 'bin', op: '*', a: { t: 'call', n: 'exp', args: [u2] }, b: { t: 'num', v: 1 } }),
        ln: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: u2 }),
        log: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '*', a: u2, b: { t: 'call', n: 'ln', args: [{ t: 'num', v: 10 }] } } }),
        log10: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '*', a: u2, b: { t: 'call', n: 'ln', args: [{ t: 'num', v: 10 }] } } }),
        log2: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '*', a: u2, b: { t: 'call', n: 'ln', args: [{ t: 'num', v: 2 }] } } }),
        sqrt: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '*', a: { t: 'num', v: 2 }, b: { t: 'call', n: 'sqrt', args: [u2] } } }),
        sinh: u2 => ({ t: 'call', n: 'cosh', args: [u2] }),
        cosh: u2 => ({ t: 'call', n: 'sinh', args: [u2] }),
        tanh: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '^', a: { t: 'call', n: 'cosh', args: [u2] }, b: { t: 'num', v: 2 } } }),
        asin: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'call', n: 'sqrt', args: [{ t: 'bin', op: '-', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '^', a: u2, b: { t: 'num', v: 2 } } }] } }),
        acos: u2 => ({ t: 'un', op: '-', a: { t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'call', n: 'sqrt', args: [{ t: 'bin', op: '-', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '^', a: u2, b: { t: 'num', v: 2 } } }] } } }),
        atan: u2 => ({ t: 'bin', op: '/', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '+', a: { t: 'num', v: 1 }, b: { t: 'bin', op: '^', a: u2, b: { t: 'num', v: 2 } } } }),
        abs: u2 => ({ t: 'bin', op: '*', a: { t: 'call', n: 'sign', args: [u2] }, b: { t: 'num', v: 1 } })
      };
      const RULES = {
        sin: 'Chain rule: d/d' + v + '[sin u] = cos(u)\u00B7u\u2032',
        cos: 'Chain rule: d/d' + v + '[cos u] = \u2212sin(u)\u00B7u\u2032',
        tan: 'Chain rule: d/d' + v + '[tan u] = u\u2032/cos(u)\u00B2',
        exp: 'Chain rule: d/d' + v + '[exp u] = exp(u)\u00B7u\u2032',
        ln: 'Chain rule: d/d' + v + '[ln u] = u\u2032/u',
        log: 'Chain rule: d/d' + v + '[log u] = u\u2032/(u\u00B7ln 10)',
        log10: 'Chain rule: d/d' + v + '[log10 u] = u\u2032/(u\u00B7ln 10)',
        log2: 'Chain rule: d/d' + v + '[log2 u] = u\u2032/(u\u00B7ln 2)',
        sqrt: 'Chain rule: d/d' + v + '[\u221Au] = u\u2032/(2\u221Au)',
        sinh: 'Chain rule: d/d' + v + '[sinh u] = cosh(u)\u00B7u\u2032',
        cosh: 'Chain rule: d/d' + v + '[cosh u] = sinh(u)\u00B7u\u2032',
        tanh: 'Chain rule: d/d' + v + '[tanh u] = u\u2032/cosh(u)\u00B2',
        asin: 'Chain rule: d/d' + v + '[asin u] = u\u2032/\u221A(1\u2212u\u00B2)',
        acos: 'Chain rule: d/d' + v + '[acos u] = \u2212u\u2032/\u221A(1\u2212u\u00B2)',
        atan: 'Chain rule: d/d' + v + '[atan u] = u\u2032/(1+u\u00B2)',
        abs: 'Chain rule: d/d' + v + '[|u|] = sign(u)\u00B7u\u2032'
      };
      if (!TABLE[name] || !RULES[name]) {
        throw new Error('Symbolic derivative of "' + name + '" is not supported yet; use derivative(' + ENG.stringify(node) + ', x0) numerically');
      }
      if (node.args.length !== 1) {
        throw new Error('Symbolic derivative supported for single-argument "' + name + '" only');
      }
      const body = TABLE[name](u);
      return push(RULES[name], simplify({ t: 'bin', op: '*', a: simplify(body), b: du }));
    }

    throw new Error('Cannot differentiate this expression symbolically');
  }

  function isConstIn(node, v) {
    const free = ENG.freeVariables(node);
    return !free.has(v);
  }

  /* ---------------- Polynomial coefficient extraction ---------------- */
  // Returns [c0, c1, c2, ...] (lowest degree first) of the expression in
  // variable v, with every other free variable evaluated from scope. Returns
  // null when the expression is not a polynomial in v (degree <= 8).
  function polyCoeffs(node, v, scope) {
    const MAXDEG = 8;
    function polyOf(n) {
      switch (n.t) {
        case 'num': return [n.v];
        case 'var':
          if (n.n === v) return [0, 1];
          if (n.n in ENG.CONSTS) return [ENG.CONSTS[n.n]];
          if (scope && n.n in scope && typeof scope[n.n] === 'number') return [scope[n.n]];
          return null;
        case 'un':
          if (n.op === '-') { const p = polyOf(n.a); return p && p.map(x => -x); }
          if (n.op === '!') return constNum(n);
          return null;
        case 'bin': {
          const a = polyOf(n.a), b = polyOf(n.b);
          if (!a || !b) return null;
          if (n.op === '+') return addP(a, b);
          if (n.op === '-') return addP(a, b.map(x => -x));
          if (n.op === '*') return mulP(a, b);
          if (n.op === '/') {
            if (b.length === 1) {
              if (b[0] === 0) return null;
              return a.map(x => x / b[0]);
            }
            return null;
          }
          if (n.op === '^') {
            if (b.length === 1 && Number.isInteger(b[0]) && b[0] >= 0 && b[0] <= MAXDEG) {
              let r = [1];
              for (let i = 0; i < b[0]; i++) { r = mulP(r, a); if (r.length > MAXDEG + 1) return null; }
              return r;
            }
            if (b.length === 1 && a.length === 1) return [Math.pow(a[0], b[0])];
            return null;
          }
          return null;
        }
        case 'call': return constNum(n);
        case 'vec': return null;
      }
      return null;
    }
    function constNum(n) {
      try {
        const val = ENG.compile(n)(scope || {});
        return [val];
      } catch (e) { return null; }
    }
    function addP(a, b) {
      const r = new Array(Math.max(a.length, b.length)).fill(0);
      for (let i = 0; i < a.length; i++) r[i] += a[i];
      for (let i = 0; i < b.length; i++) r[i] += b[i];
      return trimP(r);
    }
    function mulP(a, b) {
      if (a.length + b.length - 2 > MAXDEG) return null;
      const r = new Array(a.length + b.length - 1).fill(0);
      for (let i = 0; i < a.length; i++)
        for (let j = 0; j < b.length; j++) r[i + j] += a[i] * b[j];
      return trimP(r);
    }
    function trimP(r) {
      let last = r.length - 1;
      while (last > 0 && Math.abs(r[last]) < 1e-12) last--;
      return r.slice(0, last + 1);
    }
    const p = polyOf(node);
    if (p) {
      let last = p.length - 1;
      while (last > 0 && Math.abs(p[last]) < 1e-12) last--;
      return p.slice(0, last + 1);
    }
    return null;
  }

  const API = {
    simplify: simplify,
    differentiate: function (ast, v) {
      const steps = [];
      const result = differentiate(ast, v, steps, 0);
      return { result: simplify(result), steps: steps };
    },
    polyCoeffs: polyCoeffs
  };

  global.AxiomSym = API;
  ENG.simplifyLater = API.simplify;
})(typeof window !== 'undefined' ? window : globalThis);
