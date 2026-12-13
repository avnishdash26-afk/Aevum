'use strict';
// Quadratic inequalities with letters (roots checked with numbers), and 3D surfaces. Run with: node --test scripts/mathx-round5.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { route } = require('../utils/mathx/router');
const { evaluate } = require('../utils/mathx/evaluator');
const { svgForSpec, svgForSurface } = require('../utils/mathx/graph');
const E = require('../utils/mathx/engine');

const num = (text, vars) => evaluate(text, vars).value.re;
const vars = (a, b, c) => ({ a: new E.C(a, 0), b: new E.C(b, 0), c: new E.C(c, 0) });

test('a quadratic inequality with letters gives cases by the signs of a and the discriminant', () => {
  const text = route('a*x^2 + b*x + c > 0', {}).text;
  assert.match(text, /^D = b\^2 - 4ac/);
  assert.match(text, /if a > 0 and D > 0:/);
  assert.match(text, /if a < 0 and D = 0: no x/);
  assert.match(text, /if a = 0:/);
});

test('the roots in the cases are right: a > 0 puts the smaller root first', () => {
  const lines = route('a*x^2 + b*x + c > 0', {}).text.split('\n');
  const line = lines.find(l => l.startsWith('if a > 0 and D > 0'));
  const [lo, hi] = line.replace(/^if a > 0 and D > 0: x < /, '').split(' or x > ');
  // x² - 3x + 2 has roots 1 and 2.
  assert.ok(Math.abs(num(lo, vars(1, -3, 2)) - 1) < 1e-9);
  assert.ok(Math.abs(num(hi, vars(1, -3, 2)) - 2) < 1e-9);
});

test('the roots in the cases are right: a < 0 flips the order', () => {
  const lines = route('a*x^2 + b*x + c > 0', {}).text.split('\n');
  const line = lines.find(l => l.startsWith('if a < 0 and D > 0'));
  const [lo, hi] = line.replace(/^if a < 0 and D > 0: /, '').split(' < x < ');
  // -x² + 3x - 2 has roots 1 and 2, and is positive between them.
  assert.ok(Math.abs(num(lo, vars(-1, 3, -2)) - 1) < 1e-9);
  assert.ok(Math.abs(num(hi, vars(-1, 3, -2)) - 2) < 1e-9);
});

test('when a is a number, only the matching cases are given', () => {
  const text = route('x^2 + b*x + c <= 0', {}).text;
  assert.doesNotMatch(text, /if a/);
  assert.match(text, /if D > 0: .* ≤ x ≤ /);
  assert.match(text, /if D < 0: no x/);
});

test('a 3D surface is drawn as a wireframe, from the router', () => {
  const spec = route('graph z = x^2 + y^2 from -2 to 2', {}).graph;
  assert.equal(spec.kind, 'surface');
  const svg = svgForSpec(spec);
  assert.match(svg, /<svg/);
  assert.ok((svg.match(/<line/g) || []).length > 1000);
});

test('a surface with no real values is refused', () => {
  assert.throws(() => svgForSurface('sqrt(-x^2 - y^2 - 1)', -1, 1), /no real values/);
});

test('the other graph kinds still work', () => {
  assert.equal(route('graph x^2 + y^2 = 4', {}).graph.kind, 'implicit');
  assert.equal(route('graph y = sin(x)', {}).graph.kind, 'function');
});
