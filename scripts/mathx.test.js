'use strict';
// mathx tests. Run with: node --test scripts/mathx.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../utils/mathx/evaluator');

const num = (src, vars) => {
  const r = evaluate(src, vars);
  assert.equal(r.ok, true, `${src}: ${r.error}`);
  return r.value;
};
const close = (src, expected, tol = 1e-7) => {
  const v = num(src);
  const got = typeof v === 'number' ? v : v.re;
  assert.ok(Math.abs(got - expected) <= tol, `${src} = ${got}, expected ${expected}`);
};

test('arithmetic follows the usual order', () => {
  close('2+3*4', 14);
  close('2^3^2', 512);
  close('-2^2', -4);
  close('(1+2)*3', 9);
  close('2π', 2 * Math.PI);
  close('10 ÷ 4 × 2', 5);
});

test('constants and Greek letters', () => {
  close('π', Math.PI);
  close('τ', 2 * Math.PI);
  close('φ', (1 + Math.sqrt(5)) / 2);
  close('γ', 0.5772156649015329, 1e-9);
  close('e', Math.E);
  assert.equal(num('α + 1', { α: 2 }).re, 3);
});

test('complex numbers: e^(iπ) + 1 is zero', () => {
  const v = num('e^(iπ)+1');
  assert.ok(Math.abs(v.re) < 1e-12 && Math.abs(v.im) < 1e-12);
  const w = num('e^(iθ)', { θ: 0.5 });
  assert.ok(Math.abs(w.re - Math.cos(0.5)) < 1e-9 && Math.abs(w.im - Math.sin(0.5)) < 1e-9);
});

test('trig, inverse trig, hyperbolic, log and exp', () => {
  close('sin(π/2)', 1);
  close('cos(0)', 1);
  close('tan(π/4)', 1, 1e-9);
  close('cot(π/4)', 1, 1e-9);
  close('arcsin(1)', Math.PI / 2, 1e-9);
  close('arccos(0)', Math.PI / 2, 1e-9);
  close('arctan(1)', Math.PI / 4, 1e-9);
  close('cosh(0)', 1);
  close('tanh(0)', 0);
  close('ln(e)', 1, 1e-9);
  close('log(100)', 2, 1e-9);
  close('exp(0)', 1);
});

test('degrees', () => {
  close('180°', Math.PI, 1e-12);
  close('90°', Math.PI / 2, 1e-12);
});

test('abs, floor, ceil, min, max, gcd, lcm, mod', () => {
  close('|-3|', 3);
  close('floor(3.7)', 3);
  close('ceil(3.2)', 4);
  close('min(2,5)', 2);
  close('max(2,5)', 5);
  close('gcd(12,18)', 6);
  close('lcm(4,6)', 12);
  close('mod(10,3)', 1);
  close('5!', 120);
  close('√16', 4);
  close('∛27', 3, 1e-9);
});

test('special functions: Γ, ζ, erf', () => {
  close('Γ(5)', 24, 1e-9);
  close('Γ(0.5)', Math.sqrt(Math.PI), 1e-9);
  close('ζ(2)', Math.PI * Math.PI / 6, 1e-9);
  close('ζ(4)', Math.pow(Math.PI, 4) / 90, 1e-9);
  close('erf(0)', 0);
  close('erf(1)', 0.8427007929, 1e-8);
});

test('sums and products', () => {
  close('∑[k=1 to 10] k', 55);
  close('∑[k=1 to 4] k^2', 30);
  close('∏[k=1 to 5] k', 120);
});

test('integrals with bounds and their differential', () => {
  close('∫[0 to 1] x^2 dx', 1 / 3, 1e-7);
  close('∫[0 to π] sin(x) dx', 2, 1e-7);
  close('∫[0 to 2] x dx', 2, 1e-7);
  close('∫[0 to ∞] e^(-x) dx', 1, 1e-6);
  close('∫[0 to 1] ln(x) dx', -1, 1e-6);
});

test('the integral from the question gives a finite number', () => {
  const r = evaluate('∫ [0 to 2π] ln|Γ(e^(iθ))ζ(e^(iθ))| dθ');
  assert.equal(r.ok, true, r.error);
});

test('derivatives and limits', () => {
  close('∂[x](x^3) at x=2', 12, 1e-6);
  close('lim[x→0] sin(x)/x', 1, 1e-6);
  close('lim[x→∞] (x+1)/x', 1, 1e-6);
});

test('nabla: gradient, divergence, curl and Laplacian', () => {
  const g = num('∇(x^2*y) at (1, 2, 0)');
  assert.ok(Math.abs(g.items[0].re - 4) < 1e-5);
  assert.ok(Math.abs(g.items[1].re - 1) < 1e-5);
  assert.ok(Math.abs(g.items[2].re) < 1e-5);
  close('∇·(x,y,z) at (1,2,3)', 3, 1e-5);
  const c = num('∇×(-y, x, 0) at (1, 2, 3)');
  assert.ok(Math.abs(c.items[2].re - 2) < 1e-5);
  assert.ok(Math.abs(c.items[0].re) < 1e-5 && Math.abs(c.items[1].re) < 1e-5);
  close('∇²(x^2*y) at (1, 2, 0)', 4, 1e-4);
});

test('determinants, dot product and angles', () => {
  close('det([[1,2],[3,4]])', -2, 1e-9);
  close('det([[2,0,0],[0,3,0],[0,0,4]])', 24, 1e-9);
  close('⟨(1,2,3),(4,5,6)⟩', 32);
  close('angle((1,0),(0,1))', Math.PI / 2, 1e-9);
});

test('comparisons, tolerance and proportionality', () => {
  assert.equal(num('2 < 3'), true);
  assert.equal(num('2 ≥ 3'), false);
  assert.equal(num('1 ≈ 1.0000000001'), true);
  assert.equal(num('1 ≠ 2'), true);
  assert.equal(num('2 = 2'), true);
  assert.ok(evaluate('x ∝ y').ok);
});

test('number sets and logic', () => {
  assert.equal(num('3 ∈ ℤ'), true);
  assert.equal(num('√2 ∈ ℚ'), false);
  assert.equal(num('2.5 ∈ ℝ'), true);
  assert.equal(num('i ∈ ℝ'), false);
  assert.equal(num('i ∈ ℂ'), true);
  assert.equal(num('(1 < 2) ∧ (2 < 3)'), true);
  assert.equal(num('¬(1 < 2)'), false);
  assert.equal(num('(1 > 2) ⇒ (1 = 0)'), true);
});

test('errors are reported, not thrown', () => {
  const r = evaluate('1/0');
  assert.equal(r.ok, false);
  assert.match(r.error, /division by zero/);
  assert.equal(evaluate('foo+1').ok, false);
  assert.equal(evaluate('det([[1,2,3,4,5],[1,2,3,4,5],[1,2,3,4,5],[1,2,3,4,5],[1,2,3,4,5]])').ok, false);
  assert.equal(evaluate('(((').ok, false);
});

test('the integral from the question: value and error estimate', () => {
  const r = evaluate('∫ [0 to 2π] ln|Γ(e^(iθ))ζ(e^(iθ))| dθ');
  assert.equal(r.ok, true, r.error);
  assert.ok(Math.abs(r.value.re - (-4.355172181)) < 1e-6, `value ${r.value.re}`);
  assert.match(r.text, /error about/);
});
