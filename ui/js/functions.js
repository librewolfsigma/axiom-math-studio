/* Axiom function library registry.
 * Every function is documented and searchable in the app's Reference tab.
 * Angle-unit-aware trig (rad/deg) via scope.__angleUnit. */
(function (global) {
  'use strict';
  const E = global.AxiomEngine;

  const registry = {};
  const order = []; // insertion order for reference listing

  function toRad(x, s) { return (s && s.__angleUnit === 'deg') ? x * Math.PI / 180 : x; }
  function fromRad(x, s) { return (s && s.__angleUnit === 'deg') ? x * 180 / Math.PI : x; }

  function def(name, arityMin, arityMax, fn, cat, sig, desc, example) {
    registry[name] = {
      name: name,
      arityMin: arityMin,
      arityMax: arityMax,
      fn: fn,
      cat: cat,
      sig: sig,
      desc: desc,
      example: example,
      checkArity: function (n, fname) {
        if (n < this.arityMin || n > this.arityMax) {
          const expect = (this.arityMin === this.arityMax)
            ? this.arityMin + ' argument' + (this.arityMin === 1 ? '' : 's')
            : this.arityMin + '..' + this.arityMax + ' arguments';
          throw new Error(fname + '() expects ' + expect + ', got ' + n);
        }
      }
    };
    order.push(name);
  }

  /* ---------------- Basic ---------------- */
  def('abs', 1, 1, a => Math.abs(a[0]), 'Basic', 'abs(x)', 'Absolute value.', 'abs(-3)');
  def('sign', 1, 1, a => Math.sign(a[0]), 'Basic', 'sign(x)', 'Sign: -1, 0 or 1.', 'sign(-9)');
  def('sqrt', 1, 1, a => Math.sqrt(a[0]), 'Basic', 'sqrt(x)', 'Square root.', 'sqrt(2)');
  def('cbrt', 1, 1, a => Math.cbrt(a[0]), 'Basic', 'cbrt(x)', 'Cube root.', 'cbrt(27)');
  def('root', 2, 2, a => (a[0] < 0 && Math.round(a[1]) % 2 === 1) ? -Math.pow(-a[0], 1 / a[1]) : Math.pow(a[0], 1 / a[1]), 'Basic', 'root(x, n)', 'n-th root of x.', 'root(27, 3)');
  def('exp', 1, 1, a => Math.exp(a[0]), 'Basic', 'exp(x)', 'Exponential e^x.', 'exp(1)');
  def('ln', 1, 1, a => Math.log(a[0]), 'Basic', 'ln(x)', 'Natural logarithm (base e).', 'ln(e)');
  def('log', 1, 2, a => a.length === 1 ? Math.log10(a[0]) : Math.log(a[0]) / Math.log(a[1]), 'Basic', 'log(x) or log(x, base)', 'Logarithm: base 10 by default, custom base as 2nd arg.', 'log(1000)');
  def('log2', 1, 1, a => Math.log2(a[0]), 'Basic', 'log2(x)', 'Logarithm base 2.', 'log2(8)');
  def('log10', 1, 1, a => Math.log10(a[0]), 'Basic', 'log10(x)', 'Logarithm base 10.', 'log10(100)');
  def('mod', 2, 2, a => ((a[0] % a[1]) + a[1]) % a[1], 'Basic', 'mod(a, b)', 'Modulo, always non-negative for positive b.', 'mod(10, 3)');
  def('floor', 1, 1, a => Math.floor(a[0]), 'Basic', 'floor(x)', 'Round down.', 'floor(2.7)');
  def('ceil', 1, 1, a => Math.ceil(a[0]), 'Basic', 'ceil(x)', 'Round up.', 'ceil(2.1)');
  def('round', 1, 2, a => a.length === 1 ? Math.round(a[0]) : Math.round(a[0] * Math.pow(10, a[1])) / Math.pow(10, a[1]), 'Basic', 'round(x, digits?)', 'Round to nearest, optionally to N decimal digits.', 'round(pi, 2)');
  def('trunc', 1, 1, a => Math.trunc(a[0]), 'Basic', 'trunc(x)', 'Drop the fractional part.', 'trunc(-2.7)');
  def('fract', 1, 1, a => a[0] - Math.floor(a[0]), 'Basic', 'fract(x)', 'Fractional part of x.', 'fract(3.14)');
  def('hypot', 1, 99, a => Math.hypot(...a), 'Basic', 'hypot(a, b, ...)', 'Square root of the sum of squares.', 'hypot(3, 4)');

  /* min / max and friends - the headline fix */
  def('min', 2, 99, a => Math.min(...a), 'Basic', 'min(a, b, ...)', 'Smallest of all arguments. Also plots min(f(x), g(x)).', 'min(3, 7, 5)');
  def('max', 2, 99, a => Math.max(...a), 'Basic', 'max(a, b, ...)', 'Largest of all arguments.', 'max(-2, 5)');
  def('clamp', 3, 3, a => Math.min(Math.max(a[0], a[1]), a[2]), 'Basic', 'clamp(x, lo, hi)', 'Constrain x to [lo, hi].', 'clamp(15, 0, 10)');
  def('lerp', 3, 3, a => a[0] + (a[1] - a[0]) * a[2], 'Basic', 'lerp(a, b, t)', 'Linear interpolation from a to b by t in [0, 1].', 'lerp(0, 10, 0.3)');
  def('gcd', 2, 2, a => { let x = Math.abs(Math.round(a[0])), y = Math.abs(Math.round(a[1])); while (y) { const t = y; y = x % y; x = t; } return x; }, 'Number theory', 'gcd(a, b)', 'Greatest common divisor.', 'gcd(12, 18)');
  def('lcm', 2, 2, a => { const x = Math.abs(Math.round(a[0])), y = Math.abs(Math.round(a[1])); return x ? x / gcdPair(x, y) * y : 0; }, 'Number theory', 'lcm(a, b)', 'Least common multiple.', 'lcm(4, 6)');
  function gcdPair(x, y) { while (y) { const t = y; y = x % y; x = t; } return x; }
  def('fact', 1, 1, a => E.factorial(a[0]), 'Combinatorics', 'fact(n)', 'Factorial n! (also writes n!).', 'fact(5)');
  def('gamma', 1, 1, a => E.gamma(a[0]), 'Combinatorics', 'gamma(x)', 'Gamma function; gamma(n) = (n-1)!.', 'gamma(5)');
  def('lgamma', 1, 1, a => Math.log(Math.abs(E.gamma(a[0]))), 'Combinatorics', 'lgamma(x)', 'Natural log of |gamma(x)|.', 'lgamma(5)');
  def('nCr', 2, 2, a => E.factorial(a[0]) / (E.factorial(a[1]) * E.factorial(a[0] - a[1])), 'Combinatorics', 'nCr(n, r)', 'Binomial coefficient "n choose r".', 'nCr(5, 2)');
  def('nPr', 2, 2, a => E.factorial(a[0]) / E.factorial(a[0] - a[1]), 'Combinatorics', 'nPr(n, r)', 'Number of permutations of r out of n.', 'nPr(5, 2)');
  def('fib', 1, 1, a => { let n = Math.round(a[0]); if (n < 0) return NaN; let p = 0, q = 1; for (let i = 0; i < n; i++) { const t = p + q; p = q; q = t; } return p; }, 'Number theory', 'fib(n)', 'n-th Fibonacci number.', 'fib(10)');
  def('isPrime', 1, 1, a => { let n = Math.round(a[0]); if (n < 2) return 0; if (n % 2 === 0) return n === 2 ? 1 : 0; for (let i = 3; i * i <= n; i += 2) if (n % i === 0) return 0; return 1; }, 'Number theory', 'isPrime(n)', '1 if n is prime, else 0.', 'isPrime(97)');

  /* ---------------- Trigonometry ---------------- */
  def('sin', 1, 1, (a, s) => Math.sin(toRad(a[0], s)), 'Trigonometry', 'sin(x)', 'Sine.', 'sin(pi/2)');
  def('cos', 1, 1, (a, s) => Math.cos(toRad(a[0], s)), 'Trigonometry', 'cos(x)', 'Cosine.', 'cos(0)');
  def('tan', 1, 1, (a, s) => Math.tan(toRad(a[0], s)), 'Trigonometry', 'tan(x)', 'Tangent.', 'tan(pi/4)');
  def('asin', 1, 1, (a, s) => fromRad(Math.asin(a[0]), s), 'Trigonometry', 'asin(x)', 'Inverse sine (arcsin).', 'asin(1)');
  def('acos', 1, 1, (a, s) => fromRad(Math.acos(a[0]), s), 'Trigonometry', 'acos(x)', 'Inverse cosine (arccos).', 'acos(1)');
  def('atan', 1, 1, (a, s) => fromRad(Math.atan(a[0]), s), 'Trigonometry', 'atan(x)', 'Inverse tangent (arctan).', 'atan(1)');
  def('atan2', 2, 2, (a, s) => fromRad(Math.atan2(a[0], a[1]), s), 'Trigonometry', 'atan2(y, x)', 'Angle of point (x, y) from the positive x-axis.', 'atan2(1, 1)');
  def('sec', 1, 1, (a, s) => 1 / Math.cos(toRad(a[0], s)), 'Trigonometry', 'sec(x)', 'Secant: 1/cos(x).', 'sec(0)');
  def('csc', 1, 1, (a, s) => 1 / Math.sin(toRad(a[0], s)), 'Trigonometry', 'csc(x)', 'Cosecant: 1/sin(x).', 'csc(pi/2)');
  def('cot', 1, 1, (a, s) => 1 / Math.tan(toRad(a[0], s)), 'Trigonometry', 'cot(x)', 'Cotangent: 1/tan(x).', 'cot(pi/4)');
  def('deg', 1, 1, a => a[0] * 180 / Math.PI, 'Trigonometry', 'deg(rad)', 'Convert radians to degrees.', 'deg(pi)');
  def('rad', 1, 1, a => a[0] * Math.PI / 180, 'Trigonometry', 'rad(deg)', 'Convert degrees to radians.', 'rad(180)');

  /* ---------------- Hyperbolic ---------------- */
  def('sinh', 1, 1, a => Math.sinh(a[0]), 'Hyperbolic', 'sinh(x)', 'Hyperbolic sine.', 'sinh(1)');
  def('cosh', 1, 1, a => Math.cosh(a[0]), 'Hyperbolic', 'cosh(x)', 'Hyperbolic cosine.', 'cosh(1)');
  def('tanh', 1, 1, a => Math.tanh(a[0]), 'Hyperbolic', 'tanh(x)', 'Hyperbolic tangent.', 'tanh(1)');
  def('asinh', 1, 1, a => Math.asinh(a[0]), 'Hyperbolic', 'asinh(x)', 'Inverse hyperbolic sine.', 'asinh(1)');
  def('acosh', 1, 1, a => Math.acosh(a[0]), 'Hyperbolic', 'acosh(x)', 'Inverse hyperbolic cosine.', 'acosh(1)');
  def('atanh', 1, 1, a => Math.atanh(a[0]), 'Hyperbolic', 'atanh(x)', 'Inverse hyperbolic tangent.', 'atanh(0.5)');

  /* ---------------- Statistics ---------------- */
  def('mean', 1, 99, a => a.reduce((x, y) => x + y, 0) / a.length, 'Statistics', 'mean(a, b, ...)', 'Arithmetic mean.', 'mean(2, 4, 9)');
  def('median', 1, 99, a => { const v = a.slice().sort((x, y) => x - y); const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; }, 'Statistics', 'median(a, b, ...)', 'Median of the values.', 'median(1, 9, 3)');
  def('stdev', 1, 99, a => { const m = a.reduce((x, y) => x + y, 0) / a.length; const v = a.reduce((x, y) => x + (y - m) * (y - m), 0) / (a.length - 1); return Math.sqrt(v); }, 'Statistics', 'stdev(a, b, ...)', 'Sample standard deviation.', 'stdev(2, 4, 4, 4, 5, 5, 7, 9)');
  def('rand', 0, 2, a => a.length === 0 ? Math.random() : a[0] + Math.random() * (a[1] - a[0]), 'Statistics', 'rand(a, b)', 'Random number in [a, b); rand() gives [0, 1).', 'rand(0, 1)');
  def('randi', 2, 2, a => Math.floor(a[0] + Math.random() * (a[1] - a[0] + 1)), 'Statistics', 'randi(a, b)', 'Random integer in [a, b].', 'randi(1, 6)');
  def('randn', 0, 0, () => { let u = 0, v = 0; while (u === 0) u = Math.random(); while (v === 0) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }, 'Statistics', 'randn()', 'Standard normal random number.', 'randn()');

  /* ---------------- Vectors (2D & 3D) ---------------- */
  function assertVec(v, fname, i) {
    if (!Array.isArray(v)) throw new Error(fname + '(): argument ' + (i + 1) + ' must be a vector like [1, 2, 3]');
    return v;
  }
  def('len', 1, 1, a => { const v = assertVec(a[0], 'len', 0); return Math.sqrt(v.reduce((x, y) => x + y * y, 0)); }, 'Vectors', 'len(v)', 'Magnitude (length) of a 2D/3D vector.', 'len([3, 4])');
  def('dot', 2, 2, a => { const u = assertVec(a[0], 'dot', 0), v = assertVec(a[1], 'dot', 1); if (u.length !== v.length) throw new Error('dot(): dimension mismatch'); return u.reduce((x, y, i) => x + y * v[i], 0); }, 'Vectors', 'dot(u, v)', 'Dot (scalar) product.', 'dot([1, 2, 3], [4, 5, 6])');
  def('cross', 2, 2, a => { const u = assertVec(a[0], 'cross', 0), v = assertVec(a[1], 'cross', 1); if (u.length !== 3 || v.length !== 3) throw new Error('cross(): both vectors must be 3D'); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; }, 'Vectors', 'cross(u, v)', '3D cross product.', 'cross([1, 0, 0], [0, 1, 0])');
  def('unit', 1, 1, a => { const v = assertVec(a[0], 'unit', 0); const m = Math.sqrt(v.reduce((x, y) => x + y * y, 0)); return m === 0 ? v.slice() : v.map(x => x / m); }, 'Vectors', 'unit(v)', 'Unit vector in the direction of v.', 'unit([3, 4])');
  def('dist', 2, 2, a => { const u = assertVec(a[0], 'dist', 0), v = assertVec(a[1], 'dist', 1); return Math.sqrt(u.reduce((x, y, i) => x + (y - v[i]) * (y - v[i]), 0)); }, 'Vectors', 'dist(a, b)', 'Distance between two points.', 'dist([0, 0], [3, 4])');
  def('angle', 2, 2, (a, s) => { const u = assertVec(a[0], 'angle', 0), v = assertVec(a[1], 'angle', 1); const d = u.reduce((x, y, i) => x + y * v[i], 0); const m1 = Math.sqrt(u.reduce((x, y) => x + y * y, 0)); const m2 = Math.sqrt(v.reduce((x, y) => x + y * y, 0)); return fromRad(Math.acos(Math.min(1, Math.max(-1, d / (m1 * m2)))), s); }, 'Vectors', 'angle(u, v)', 'Angle between two vectors.', 'angle([1, 0], [0, 1])');
  def('proj', 2, 2, a => { const u = assertVec(a[0], 'proj', 0), v = assertVec(a[1], 'proj', 1); const d = u.reduce((x, y, i) => x + y * v[i], 0); const m2 = v.reduce((x, y) => x + y * y, 0); const k = d / m2; return v.map(x => x * k); }, 'Vectors', 'proj(u, v)', 'Projection of u onto v.', 'proj([3, 4], [1, 0])');

  /* ---------------- Calculus & logic ---------------- */
  def('if', 3, 3, null, 'Calculus & logic', 'if(cond, a, b)', 'Return a when cond is true (non-zero), otherwise b.', 'if(x > 0, 1, -1)');
  def('derivative', 2, 2, null, 'Calculus & logic', 'derivative(f, x0)', 'Numeric derivative of f at x0. Use the Solve tab for symbolic + steps.', 'derivative(x^2, 3)');
  def('integral', 3, 3, null, 'Calculus & logic', 'integral(f, a, b)', 'Definite integral of f from a to b (Simpson).', 'integral(x^2, 0, 1)');
  def('limit', 2, 2, null, 'Calculus & logic', 'limit(f, x0)', 'Numeric limit of f as x approaches x0.', 'limit(sin(x)/x, 0)');
  def('sum', 4, 4, null, 'Calculus & logic', 'sum(expr, k, from, to)', 'Sum of expr over integer k from "from" to "to".', 'sum(k^2, k, 1, 10)');
  def('product', 4, 4, null, 'Calculus & logic', 'product(expr, k, from, to)', 'Product of expr over integer k.', 'product(k, k, 1, 5)');

  const funcNames = order.slice();

  const API = {
    registry: registry,
    order: order,
    funcNames: function () { return funcNames.slice(); },
    isFunction: name => Object.prototype.hasOwnProperty.call(registry, name),
    categories: function () {
      const cats = [];
      order.forEach(n => { if (cats.indexOf(registry[n].cat) < 0) cats.push(registry[n].cat); });
      return cats;
    },
    byCategory: function () {
      const map = {};
      order.forEach(n => { const c = registry[n].cat; (map[c] = map[c] || []).push(registry[n]); });
      return map;
    }
  };

  global.AxiomFuncs = API;
})(typeof window !== 'undefined' ? window : globalThis);
