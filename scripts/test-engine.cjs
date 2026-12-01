/* Axiom engine test suite - runs in Node (CI) and locally. */
'use strict';
const fs = require('fs');
const path = require('path');

const UI = path.join(__dirname, '..', 'ui', 'js');
const files = ['engine.js', 'functions.js', 'symbolic.js', 'solver.js'];
const code = files.map(f => fs.readFileSync(path.join(UI, f), 'utf8')).join('\n');
// Eval in this context so window/globalThis wiring works in Node
eval(code);

const E = globalThis.AxiomEngine;
const F = globalThis.AxiomFuncs;
const S = globalThis.AxiomSym;
const V = globalThis.AxiomSolve;

let passed = 0, failed = 0;
function eq(name, got, want, tol) {
  const ok = typeof want === 'number' && typeof got === 'number'
    ? Math.abs(got - want) <= (tol !== undefined ? tol : 1e-9)
    : got === want;
  if (ok) { passed++; }
  else { failed++; console.error('FAIL', name, '-> got', got, 'want', want); }
}
function ok(name, cond) {
  if (cond) { passed++; }
  else { failed++; console.error('FAIL', name); }
}

/* --- parser & evaluator --- */
eq('2+3*4', E.evaluate('2+3*4'), 14);
eq('implicit mul 2x', E.evaluate('2x', { x: 3 }), 6);
eq('implicit mul 2sin(x)', E.evaluate('2sin(x)', { x: Math.PI / 2 }), 2, 1e-9);
eq('implicit mul x(x+1)', E.evaluate('x(x+1)', { x: 2 }), 6);
eq('power right assoc', E.evaluate('2^3^2'), 512);
eq('unary minus power', E.evaluate('-2^2'), -4);
eq('neg exponent', E.evaluate('2^-2'), 0.25);
eq('factorial', E.evaluate('5!'), 120);
eq('division', E.evaluate('10/4'), 2.5);
eq('parens', E.evaluate('(2+3)(4-1)'), 15);
eq('min', E.evaluate('min(3, 7, 5)'), 3);          // the headline fix
eq('max', E.evaluate('max(-2, 5)'), 5);
eq('min expr', E.evaluate('min(x^2, 4)', { x: 1 }), 1);
eq('clamp', E.evaluate('clamp(15, 0, 10)'), 10);
eq('gcd', E.evaluate('gcd(12, 18)'), 6);
eq('lcm', E.evaluate('lcm(4, 6)'), 12);
eq('nCr', E.evaluate('nCr(5, 2)'), 10);
eq('fib', E.evaluate('fib(10)'), 55);
eq('isPrime', E.evaluate('isPrime(97)'), 1);
eq('log base10', E.evaluate('log(1000)'), 3);
eq('ln', E.evaluate('ln(e)'), 1);
eq('log custom base', E.evaluate('log(8, 2)'), 3);
eq('root', E.evaluate('root(27, 3)'), 3, 1e-9);
eq('cbrt negative', E.evaluate('cbrt(-27)'), -3, 1e-9);
eq('mod', E.evaluate('mod(10, 3)'), 1);
eq('round digits', E.evaluate('round(pi, 2)'), 3.14);
eq('hypot', E.evaluate('hypot(3, 4)'), 5);
eq('gamma', E.evaluate('gamma(5)'), 24, 1e-6);
eq('sum special', E.evaluate('sum(k^2, k, 1, 10)'), 385);
eq('product special', E.evaluate('product(k, k, 1, 5)'), 120);
eq('derivative special', E.evaluate('derivative(x^2, 3)'), 6, 1e-4);
eq('integral special', E.evaluate('integral(x^2, 0, 1)'), 1 / 3, 1e-6);
eq('limit special', E.evaluate('limit(sin(x)/x, 0)'), 1, 1e-3);
eq('if special', E.evaluate('if(x > 2, 10, -10)', { x: 5 }), 10);
eq('atan2', E.evaluate('atan2(1, 1)'), Math.PI / 4, 1e-9);
eq('deg conv', E.evaluate('deg(pi)'), 180);
eq('rad conv', E.evaluate('rad(180)'), Math.PI, 1e-9);
eq('sec', E.evaluate('sec(0)'), 1);

/* vectors */
eq('len', E.evaluate('len([3, 4])'), 5);
eq('dot', E.evaluate('dot([1, 2, 3], [4, 5, 6])'), 32);
const cross = E.evaluate('cross([1, 0, 0], [0, 1, 0])');
ok('cross', Array.isArray(cross) && cross[0] === 0 && cross[1] === 0 && cross[2] === 1);
eq('unit', E.evaluate('len(unit([3, 4]))'), 1, 1e-9);
eq('dist', E.evaluate('dist([0, 0], [3, 4])'), 5);
eq('angle 90deg', E.evaluate('angle([1, 0], [0, 1])'), Math.PI / 2, 1e-9);

/* angle units */
eq('deg mode sin30', E.evaluate('sin(30)', { __angleUnit: 'deg' }), 0.5, 1e-9);
eq('deg mode asin', E.evaluate('asin(0.5)', { __angleUnit: 'deg' }), 30, 1e-9);

/* free variables */
ok('free vars', E.freeVariables(E.parse('a*x^2 + b*sin(x) - pi')).has('a'));
ok('free vars excludes pi', !E.freeVariables(E.parse('pi*x')).has('pi'));

/* stringify */
eq('stringify x^2', E.stringify(E.parse('x^2')), 'x^2');
eq('stringify num', E.stringify(E.parse('2')), '2');
ok('stringify product rule text', E.stringify(E.parse('x*y')).includes('x'));

/* --- symbolic --- */
const d1 = S.differentiate(E.parse('x^2'), 'x');
eq('diff x^2', E.evaluate(d1.result, { x: 7 }), 14);
ok('diff has steps', d1.steps.length > 0);
const d2 = S.differentiate(E.parse('sin(x)*cos(x)'), 'x');
eq('diff product trig', E.evaluate(d2.result, { x: 0.3 }), Math.cos(2 * 0.3), 1e-6);
ok('diff product steps mention rule', d2.steps.some(s => s.rule.includes('Product')));
const d3 = S.differentiate(E.parse('x^3/(x+1)'), 'x');
const want3 = (3 * 2 * 2 * (3) - 8 * 1) / 9; // manual: (3x^2(x+1)-x^3)/(x+1)^2 at x=2
eq('diff quotient', E.evaluate(d3.result, { x: 2 }), want3, 1e-6);
const d4 = S.differentiate(E.parse('sin(x^2)'), 'x');
eq('diff chain', E.evaluate(d4.result, { x: 1.5 }), 2 * 1.5 * Math.cos(2.25), 1e-6);
const d5 = S.differentiate(E.parse('ln(x)'), 'x');
eq('diff ln', E.evaluate(d5.result, { x: 4 }), 0.25, 1e-9);
const d6 = S.differentiate(E.parse('2^x'), 'x');
eq('diff a^x', E.evaluate(d6.result, { x: 1 }), 2 * Math.LN2, 1e-9);

/* poly extraction */
const p1 = S.polyCoeffs(E.parse('x^2 - 5x + 6'), 'x', {});
ok('poly deg2', p1 && p1.length === 3 && Math.abs(p1[2] - 1) < 1e-12 && Math.abs(p1[1] + 5) < 1e-12 && Math.abs(p1[0] - 6) < 1e-12);
const p2 = S.polyCoeffs(E.parse('a*x^2 + 2'), 'x', { a: 3 });
ok('poly with slider', p2 && Math.abs(p2[2] - 3) < 1e-12 && Math.abs(p2[0] - 2) < 1e-12);
const p3 = S.polyCoeffs(E.parse('sin(x)'), 'x', {});
ok('poly rejects sin', p3 === null);

/* --- solver --- */
const s1 = V.solveText('2x + 3 = 7', {});
eq('linear solution', s1.solutions[0], 2);
ok('linear steps', s1.steps.length >= 3);

const s2 = V.solveText('x^2 - 5x + 6 = 0', {});
ok('quadratic roots', s2.solutions.some(x => Math.abs(x - 2) < 1e-8) && s2.solutions.some(x => Math.abs(x - 3) < 1e-8));
ok('quadratic shows discriminant', s2.steps.some(st => st.title.toLowerCase().includes('discriminant')));

const s3 = V.solveText('x^2 + x + 1 = 0', {});
ok('quadratic complex', s3.complex === true && String(s3.solutions[0]).includes('i'));

const s4 = V.solveText('x^3 - 2x = 1', {});
ok('cubic numeric roots', s4.solutions.length === 3);

const s5 = V.solveText('sin(x) = 0.5', {});
ok('transcendental roots', s5.solutions.length >= 2);

const s6 = V.solveText('0x + 0 = 0', {});
ok('identity', s6.kind === 'identity');

const sys = V.solveSystem2x2([E.parse('2x + y = 5'), E.parse('x - y = 1')], ['x', 'y'], {});
ok('system solution', Math.abs(sys.solutions[0] - 2) < 1e-9 && Math.abs(sys.solutions[1] - 1) < 1e-9);
ok('system steps', sys.steps.length >= 3);

const sysPar = V.solveSystem2x2([E.parse('2x + y = 5'), E.parse('2x + y = 1')], ['x', 'y'], {});
ok('parallel system none', sysPar.kind === 'none');

/* --- registry completeness --- */
ok('registry has min', F.isFunction('min'));
ok('registry has max', F.isFunction('max'));
ok('registry size > 60', F.funcNames().length > 60);
ok('every entry documented', F.funcNames().every(n => F.registry[n].desc && F.registry[n].sig && F.registry[n].example && F.registry[n].cat));

/* --- syntax check of DOM-only files --- */
['graph2d.js', 'graph3d.js', 'app.js'].forEach(f => {
  const src = fs.readFileSync(path.join(UI, f), 'utf8');
  try { new Function(src); passed++; }
  catch (e) { failed++; console.error('FAIL syntax', f, e.message); }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
