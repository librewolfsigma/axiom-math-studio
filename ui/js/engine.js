/* Axiom math engine: lexer, Pratt parser, compiler/evaluator.
 * Pure JS, no DOM - runs in the webview AND in Node (CI tests). */
(function (global) {
  'use strict';

  /* ---------------- Lexer ---------------- */
  const TWO_CHAR_OPS = ['<=', '>=', '==', '!='];
  const SINGLE_OPS = '+-*/^%( ),[]=<>!';

  function tokenize(src) {
    const tokens = [];
    let i = 0;
    const n = src.length;
    while (i < n) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
      if ((c >= '0' && c <= '9') || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
        let j = i;
        while (j < n && ((src[j] >= '0' && src[j] <= '9') || src[j] === '.')) j++;
        if (src[j] === 'e' || src[j] === 'E') {
          let k = j + 1;
          if (src[k] === '-' || src[k] === '+') k++;
          if (src[k] >= '0' && src[k] <= '9') {
            j = k;
            while (j < n && src[j] >= '0' && src[j] <= '9') j++;
          }
        }
        const raw = src.slice(i, j);
        const v = parseFloat(raw);
        if (isNaN(v)) throw new Error('bad number "' + raw + '"');
        tokens.push({ t: 'num', v: v, raw: raw });
        i = j;
        continue;
      }
      if (/[A-Za-z_]/.test(c) || c === 'θ' || c === 'π') {
        let j = i;
        while (j < n && (/[A-Za-z_0-9]/.test(src[j]) || src[j] === 'θ' || src[j] === 'π')) j++;
        let name = src.slice(i, j).replace(/π/g, 'pi').replace(/θ/g, 'theta');
        tokens.push({ t: 'id', v: name });
        i = j;
        continue;
      }
      const two = src.substr(i, 2);
      if (TWO_CHAR_OPS.indexOf(two) >= 0) { tokens.push({ t: 'op', v: two }); i += 2; continue; }
      if (c === '×' || c === '·') { tokens.push({ t: 'op', v: '*' }); i++; continue; }
      if (c === '÷') { tokens.push({ t: 'op', v: '/' }); i++; continue; }
      if (c === '−' || c === '–') { tokens.push({ t: 'op', v: '-' }); i++; continue; }
      if (c === '≤') { tokens.push({ t: 'op', v: '<=' }); i++; continue; }
      if (c === '≥') { tokens.push({ t: 'op', v: '>=' }); i++; continue; }
      if (SINGLE_OPS.indexOf(c) >= 0) { tokens.push({ t: 'op', v: c }); i++; continue; }
      throw new Error('Unexpected character "' + c + '"');
    }
    tokens.push({ t: 'eof', v: null });
    return tokens;
  }

  /* ---------------- AST helpers ---------------- */
  const num = v => ({ t: 'num', v: v });
  const id = n => ({ t: 'var', n: n });
  const bin = (op, a, b) => ({ t: 'bin', op: op, a: a, b: b });
  const un = (op, a) => ({ t: 'un', op: op, a: a });
  const call = (n, args) => ({ t: 'call', n: n, args: args });
  const vec = items => ({ t: 'vec', items: items });

  /* ---------------- Parser ---------------- */
  function parse(src) {
    const tokens = tokenize(String(src));
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    function expectOp(v) {
      const tk = peek();
      if (tk.t === 'op' && tk.v === v) { next(); return; }
      throw new Error('Expected "' + v + '"' + (tk.raw ? ' near "' + tk.raw + '"' : ''));
    }

    function parseCompare() {
      let a = parseAdd();
      const rels = ['==', '!=', '<', '>', '<=', '>=', '='];
      while (peek().t === 'op' && rels.indexOf(peek().v) >= 0) {
        const op = next().v;
        a = bin(op === '=' ? '==' : op, a, parseAdd());
      }
      return a;
    }

    function parseAdd() {
      let a = parseMul();
      while (peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
        const op = next().v;
        a = bin(op, a, parseMul());
      }
      return a;
    }

    function startsAtom(tk) {
      return tk.t === 'num' || tk.t === 'id' || (tk.t === 'op' && tk.v === '(');
    }

    function parseMul() {
      let a = parseUnary();
      for (;;) {
        const tk = peek();
        if (tk.t === 'op' && (tk.v === '*' || tk.v === '/' || tk.v === '%')) {
          const op = next().v;
          a = bin(op, a, parseUnary());
        } else if (startsAtom(tk)) {
          // implicit multiplication: 2x, 2sin(x), x(x+1), (a)(b)
          a = bin('*', a, parseUnary());
        } else break;
      }
      return a;
    }

    function parseUnary() {
      const tk = peek();
      if (tk.t === 'op' && (tk.v === '-' || tk.v === '+')) {
        next();
        const operand = parseUnary();
        return tk.v === '-' ? un('-', operand) : operand;
      }
      return parsePower();
    }

    function parsePower() {
      const base = parsePostfix();
      if (peek().t === 'op' && peek().v === '^') {
        next();
        const expo = parseUnary(); // right-assoc, allows 2^-3
        return bin('^', base, expo);
      }
      return base;
    }

    function parsePostfix() {
      let a = parseAtom();
      while (peek().t === 'op' && peek().v === '!') { next(); a = un('!', a); }
      return a;
    }

    function parseAtom() {
      const tk = peek();
      if (tk.t === 'num') { next(); return num(tk.v); }
      if (tk.t === 'id') {
        next();
        const name = tk.v;
        if (peek().t === 'op' && peek().v === '(') {
          next();
          const args = [];
          if (!(peek().t === 'op' && peek().v === ')')) {
            args.push(parseExpr());
            while (peek().t === 'op' && peek().v === ',') { next(); args.push(parseExpr()); }
          }
          expectOp(')');
          return call(name, args);
        }
        // function applied without parentheses: sin x, sin x^2
        if (global.AxiomFuncs && global.AxiomFuncs.isFunction(name) && startsAtom(peek())) {
          return call(name, [parsePower()]);
        }
        return id(name);
      }
      if (tk.t === 'op' && tk.v === '(') {
        next();
        const e = parseExpr();
        expectOp(')');
        return e;
      }
      if (tk.t === 'op' && tk.v === '[') {
        next();
        const items = [parseExpr()];
        while (peek().t === 'op' && peek().v === ',') { next(); items.push(parseExpr()); }
        expectOp(']');
        return vec(items);
      }
      if (tk.t === 'eof') throw new Error('Unexpected end of expression');
      throw new Error('Unexpected "' + (tk.raw || tk.v) + '"');
    }

    function parseExpr() { return parseCompare(); }

    const ast = parseExpr();
    if (peek().t !== 'eof') throw new Error('Unexpected trailing "' + (peek().raw || peek().v) + '"');
    return ast;
  }

  /* ---------------- Compiler / evaluator ---------------- */
  const CONSTS = {
    pi: Math.PI, e: Math.E, tau: 2 * Math.PI,
    phi: (1 + Math.sqrt(5)) / 2, inf: Infinity, infinity: Infinity
  };

  function makeScope(base) {
    return Object.create(base || null);
  }

  // Compile AST into a closure (scope) => value. Much faster than tree-walking
  // per pixel while plotting.
  function compile(node) {
    switch (node.t) {
      case 'num': {
        const v = node.v;
        return () => v;
      }
      case 'var': {
        const name = node.n;
        return (s) => {
          if (name in s) return s[name];
          if (name in CONSTS) return CONSTS[name];
          throw new Error('Unknown variable "' + name + '"');
        };
      }
      case 'un': {
        const f = compile(node.a);
        if (node.op === '-') return (s) => -f(s);
        if (node.op === '!') {
          return (s) => {
            const v = f(s);
            return factorial(v);
          };
        }
        throw new Error('Unknown unary operator ' + node.op);
      }
      case 'bin': {
        const fa = compile(node.a), fb = compile(node.b);
        switch (node.op) {
          case '+': return (s) => fa(s) + fb(s);
          case '-': return (s) => fa(s) - fb(s);
          case '*': return (s) => fa(s) * fb(s);
          case '/': return (s) => fa(s) / fb(s);
          case '%': return (s) => fa(s) % fb(s);
          case '^': return (s) => Math.pow(fa(s), fb(s));
          case '<': return (s) => (fa(s) < fb(s) ? 1 : 0);
          case '>': return (s) => (fa(s) > fb(s) ? 1 : 0);
          case '<=': return (s) => (fa(s) <= fb(s) ? 1 : 0);
          case '>=': return (s) => (fa(s) >= fb(s) ? 1 : 0);
          case '==': return (s) => (Math.abs(fa(s) - fb(s)) < 1e-12 ? 1 : 0);
          case '!=': return (s) => (Math.abs(fa(s) - fb(s)) >= 1e-12 ? 1 : 0);
        }
        throw new Error('Unknown operator ' + node.op);
      }
      case 'vec': {
        const fs = node.items.map(compile);
        return (s) => fs.map(f => f(s));
      }
      case 'call': return compileCall(node);
    }
    throw new Error('Unknown node type ' + node.t);
  }

  function factorial(n) {
    if (n < 0 || Math.floor(n) !== n) {
      // fall back to gamma(n+1) for non-integers
      return gamma(n + 1);
    }
    if (n > 170) return Infinity;
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  }

  function gamma(x) {
    // Lanczos approximation
    if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
    x -= 1;
    const g = 7;
    const C = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
      771.32342877765313, -176.61502916214059, 12.507343278686905,
      -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    let a = C[0];
    const t = x + g + 0.5;
    for (let i = 1; i < g + 2; i++) a += C[i] / (x + i);
    return Math.sqrt(2 * Math.PI) * Math.pow(t, x + 0.5) * Math.exp(-t) * a;
  }

  function compileCall(node) {
    const name = node.n;
    const argfs = node.args.map(compile);
    const registry = global.AxiomFuncs ? global.AxiomFuncs.registry : {};
    const special = SPECIAL_FORMS[name];
    if (special) return special(argfs, node);
    const entry = registry[name];
    if (!entry) {
      // Not a known library function. Could be:
      //  1. a user-defined function f(x) in scope,
      //  2. implicit multiplication x(y) = x * y,
      //  3. a mistake -> error.
      // Decide at runtime from the scope.
      if (node.args.length >= 1) {
        const nm = name;
        if (node.args.length === 1) {
          const arg = argfs[0];
          return (s) => {
            const f = s[nm];
            if (typeof f === 'function') return f(arg(s));
            let base;
            if (nm in s) base = s[nm];
            else if (nm in CONSTS) base = CONSTS[nm];
            else throw new Error('Unknown variable "' + nm + '"');
            return base * arg(s);
          };
        }
        return (s) => {
          const f = s[nm];
          if (typeof f !== 'function') throw new Error('Unknown function "' + nm + '"');
          return f(...argfs.map(g => g(s)));
        };
      }
      const nm = name;
      return (s) => {
        if (nm in s) return s[nm];
        if (nm in CONSTS) return CONSTS[nm];
        throw new Error('Unknown variable "' + nm + '"');
      };
    }
    entry.checkArity(node.args.length, name);
    const fn = entry.fn;
    return (s) => fn(argfs.map(f => f(s)), s);
  }

  /* Special forms are compiled from raw AST nodes by compileSpecial below. */
  const SPECIAL_FORMS = {
    if: (argfs) => (s) => (argfs[0](s) ? argfs[1](s) : argfs[2](s))
  };

  /* Compile special forms (if / sum / product / derivative / integral / limit)
   * properly, binding the loop variable through the scope.
   *   sum(expr, k, from, to)      product(expr, k, from, to)
   *   derivative(f, x0)           limit(f, x0)        integral(f, a, b)
   * The variable of derivative/limit/integral is the first free variable
   * of the expression (conventionally x). */
  function compileSpecial(node) {
    const name = node.n;
    if (name === 'if') {
      const fc = compile(node.args[0]), fa = compile(node.args[1]), fb = compile(node.args[2]);
      return (s) => (fc(s) ? fa(s) : fb(s));
    }
    const exprNode = node.args[0];
    const body = compile(exprNode);
    let varName = 'x';
    let fromF = null, toF = null, pointF = null;

    if (name === 'sum' || name === 'product') {
      const vn = node.args[1];
      varName = (vn && vn.t === 'var') ? vn.n : 'k';
      fromF = compile(node.args[2]);
      toF = compile(node.args[3]);
    } else if (name === 'integral') {
      varName = firstFree(exprNode) || 'x';
      fromF = compile(node.args[1]);
      toF = compile(node.args[2]);
    } else if (name === 'derivative' || name === 'limit') {
      varName = firstFree(exprNode) || 'x';
      pointF = compile(node.args[1]);
    } else {
      return null;
    }

    if (name === 'derivative') {
      return (s) => {
        const x0 = pointF(s);
        const h = Math.max(1e-7, Math.abs(x0) * 1e-7);
        s[varName] = x0 + h; const a = body(s);
        s[varName] = x0 - h; const b = body(s);
        const acc = (a - b) / (2 * h);
        restoreVar(s, varName);
        return acc;
      };
    }
    if (name === 'limit') {
      return (s) => {
        const x0 = pointF(s);
        const evalAt = (x) => { s[varName] = x; const r = body(s); restoreVar(s, varName); return r; };
        const rp = [1e-4, 1e-6, 1e-8].map(evalAt);
        const rm = [1e-4, 1e-6, 1e-8].map(evalAt);
        const lp = rp[2], lm = rm[2];
        if (isFinite(lp) && isFinite(lm) && Math.abs(lp - lm) < 1e-3 * Math.max(1, Math.abs(lp))) return (lp + lm) / 2;
        if (isFinite(lp) && isFinite(lm)) return NaN;
        return isFinite(lp) ? lp : (isFinite(lm) ? lm : NaN);
      };
    }
    // sum / product / integral
    const isSum = (name === 'sum');
    return (s) => {
      const a = fromF(s), b = toF(s);
      if (name === 'integral') {
        const n = 1000;
        const h = (b - a) / n;
        let acc = 0;
        for (let i = 0; i <= n; i++) {
          s[varName] = a + i * h;
          const w = (i === 0 || i === n) ? 1 : (i % 2 ? 4 : 2);
          acc += w * body(s);
        }
        restoreVar(s, varName);
        return acc * h / 3;
      }
      const m0 = Math.round(a), n0 = Math.round(b);
      if (n0 - m0 > 1e6) throw new Error(name + ' range too large');
      let acc = isSum ? 0 : 1;
      for (let k = m0; k <= n0; k++) {
        s[varName] = k;
        const v = body(s);
        acc = isSum ? acc + v : acc * v;
      }
      restoreVar(s, varName);
      return acc;
    };
  }

  function firstFree(node) {
    const free = freeVariables(node);
    return free.size ? free.values().next().value : null;
  }

  function restoreVar(s, name) {
    if (Object.prototype.hasOwnProperty.call(s, name)) delete s[name];
  }

  const _origCompileCall = compileCall;
  const SPECIAL_NAMES = ['sum', 'product', 'derivative', 'integral', 'limit'];
  compileCall = function (node) {
    if (SPECIAL_NAMES.indexOf(node.n) >= 0) {
      const special = compileSpecial(node);
      if (special) return special;
    }
    return _origCompileCall(node);
  };

  /* ---------------- Introspection ---------------- */
  function freeVariables(node, out, fnNames) {
    out = out || new Set();
    fnNames = fnNames || (global.AxiomFuncs ? global.AxiomFuncs.funcNames() : []);
    (function walk(n, inCall) {
      if (!n) return out;
      if (n.t === 'var') { if (!inCall && fnNames.indexOf(n.n) < 0 && !(n.n in CONSTS)) out.add(n.n); return out; }
      if (n.t === 'bin') { walk(n.a, false); walk(n.b, false); return out; }
      if (n.t === 'un') { walk(n.a, false); return out; }
      if (n.t === 'vec') { n.items.forEach(x => walk(x, false)); return out; }
      if (n.t === 'call') {
        n.args.forEach((a, i) => {
          // sum/product/derivative/... second arg is the bound variable
          if ((['sum', 'product', 'derivative', 'integral', 'limit'].indexOf(n.n) >= 0) && i === 1) return;
          walk(a, false);
        });
        return out;
      }
      return out;
    })(node, false);
    return out;
  }

  /* ---------------- AST -> string (for step display) ---------------- */
  function precOf(node) {
    if (node.t === 'bin') {
      const p = { '==': 1, '!=': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '+': 2, '-': 2, '*': 3, '/': 3, '%': 3, '^': 5 };
      return p[node.op];
    }
    if (node.t === 'un') return 4;
    return 10;
  }

  function stringify(node) {
    if (!node) return '';
    switch (node.t) {
      case 'num': {
        if (node.v < 0) return '(' + fmtNum(node.v) + ')';
        return fmtNum(node.v);
      }
      case 'var': return node.n;
      case 'vec': return '[' + node.items.map(stringify).join(', ') + ']';
      case 'un':
        if (node.op === '!') return wrap(node.a, 10) + '!';
        return '-' + wrap(node.a, 4);
      case 'bin': {
        const p = precOf(node);
        const opStr = node.op === '*' ? '·' : node.op;
        if (node.op === '^') return wrap(node.a, p) + '^' + wrap(node.b, p);
        return wrap(node.a, p) + ' ' + opStr + ' ' + wrap(node.b, p);
      }
      case 'call': return node.n + '(' + node.args.map(stringify).join(', ') + ')';
    }
    return '?';
  }

  function wrap(node, prec) {
    const s = stringify(node);
    return precOf(node) < prec ? '(' + s + ')' : s;
  }

  function fmtNum(v) {
    if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
    return String(Math.round(v * 1e10) / 1e10);
  }

  /* quick numeric evaluation of a source string */
  function evaluate(src, scope) {
    const ast = typeof src === 'string' ? parse(src) : src;
    return compile(ast)(scope || {});
  }

  const API = {
    tokenize: tokenize,
    parse: parse,
    compile: compile,
    evaluate: evaluate,
    freeVariables: freeVariables,
    stringify: stringify,
    simplifyLater: null, // filled by symbolic.js
    CONSTS: CONSTS,
    factorial: factorial,
    gamma: gamma,
    makeScope: makeScope
  };

  global.AxiomEngine = API;
})(typeof window !== 'undefined' ? window : globalThis);
