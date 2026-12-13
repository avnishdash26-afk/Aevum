'use strict';
// Quartic zero case, nonlinear systems with no linear unknown (resultant), degree 5 and higher. Run with: node --test scripts/mathx-round10.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { route } = require('../utils/mathx/router');
const { evaluate } = require('../utils/mathx/evaluator');
const E = require('../utils/mathx/engine');

const vars = (letters, extra = {}) => {
  const v = Object.fromEntries(Object.entries(letters).map(([k, n]) => [k, new E.C(n, 0)]));
  return { ...v, ...extra };
};
const valueOf = (text, v) => {
  const r = evaluate(text, v);
  assert.equal(r.ok, true, `${text}: ${r.error}`);
  return r.value;
};

test('a nonlinear system with no linear unknown: every pair satisfies both equations', () => {
  const answer = route('solve x^2 + y^2 = a, x*y + y^2 = b for x, y', {}).text;
  assert.ok(!answer.includes('±'), 'every root is written out in full');
  const letters = { a: 5, b: 2 };
  const pairs = answer.split(' ; ');
  assert.ok(pairs.length >= 2);
  for (const pair of pairs) {
    const [xs, ys] = pair.split(', y = ');
    const xText = xs.replace(/^x = /, '');
    const xv = valueOf(xText, vars(letters));
    const yv = valueOf(ys, vars(letters, { x: xv }));
    const f = valueOf('x^2 + y^2 - a', vars(letters, { x: xv, y: yv }));
    const g = valueOf('x*y + y^2 - b', vars(letters, { x: xv, y: yv }));
    assert.ok(E.absC(f) < 1e-7, `first equation residual ${E.absC(f)}`);
    assert.ok(E.absC(g) < 1e-7, `second equation residual ${E.absC(g)}`);
  }
});

test('the quartic special case: when the odd part is zero, x⁴ + a·x² + b = 0 is a quadratic in x²', () => {
  const text = route('solve x^4 + a*x^2 + b = 0 for x', {}).text;
  const letters = { a: -5, b: 4 };
  // Each "±" gives two roots: one with + and one with -.
  const roots = [];
  for (const s of text.split(' ; ')) {
    const body = s.replace(/^x = /, '');
    for (const sign of body.includes('±') ? ['+', '-'] : ['']) roots.push(valueOf(body.replace('±', sign), vars(letters)));
  }
  assert.equal(roots.length, 4);
  for (const x of roots) {
    const x2 = E.mul(x, x), x4 = E.mul(x2, x2);
    const v = E.add(E.add(x4, E.mul(new E.C(letters.a, 0), x2)), new E.C(letters.b, 0));
    assert.ok(E.absC(v) < 1e-7, `residual ${E.absC(v)}`);
  }
});

test('degree 5 and higher with letters: an honest message, unless the form is solvable', () => {
  assert.match(route('solve a*x^5 + b*x^2 + c*x + d = 0 for x', {}).error, /no general formula with radicals/);
  assert.match(route('solve x^5 = a for x', {}).text, /^x = \(a\)\^\(1\/5\)/);
  assert.match(route('solve x^5 + a*x = 0 for x', {}).text, /^x = 0/);
});
