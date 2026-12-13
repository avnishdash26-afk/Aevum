'use strict';
// General cubic and quartic with letters: every named definition is evaluated in order, then each root is checked in the original equation. Run with: node --test scripts/mathx-round9.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { route } = require('../utils/mathx/router');
const { evaluate } = require('../utils/mathx/evaluator');
const E = require('../utils/mathx/engine');

// Runs the definitions and returns the roots' values for given letter values.
function rootsAt(text, letters) {
  const vars = Object.fromEntries(Object.entries(letters).map(([k, v]) => [k, new E.C(v, 0)]));
  const roots = [];
  for (const line of text.split('\n')) {
    const m = /^(\S+) = (.+)$/.exec(line);
    if (!m) continue;
    const r = evaluate(m[2], vars);
    assert.equal(r.ok, true, `${m[1]}: ${r.error}`);
    if (/^x\d+$/.test(m[1])) roots.push(r.value);
    else vars[m[1]] = r.value;
  }
  return roots;
}

// The equation's value at a root, with the letters given.
function residual(lhs, letters, root) {
  const vars = Object.fromEntries(Object.entries(letters).map(([k, v]) => [k, new E.C(v, 0)]));
  vars.x = root;
  const r = evaluate(lhs, vars);
  assert.equal(r.ok, true, r.error);
  return E.absC(r.value);
}

const cases = [
  { lhs: 'x^3 + a*x + b', letters: { a: 2, b: -5 }, scale: 10 },   // one real root, two complex
  { lhs: 'x^3 + a*x + b', letters: { a: -7, b: 6 }, scale: 10 },   // three real roots: 1, 2, -3
  { lhs: 'a*x^3 + b*x^2 + c*x + d', letters: { a: 2, b: -3, c: 1, d: 5 }, scale: 10 },
  { lhs: 'x^4 + a*x^2 + b*x + c', letters: { a: -3, b: 1, c: 2 }, scale: 10 },
  { lhs: 'x^4 + a*x^3 + b*x^2 + c*x + d', letters: { a: 1, b: -2, c: -5, d: 6 }, scale: 10 }
];

for (const c of cases) {
  test(`general solution of ${c.lhs} = 0 satisfies the equation at every root`, () => {
    const text = route(`solve ${c.lhs} = 0 for x`, {}).text;
    const roots = rootsAt(text, c.letters);
    assert.ok(roots.length >= 3, `expected at least three roots, got ${roots.length}`);
    for (const root of roots) {
      const res = residual(c.lhs, c.letters, root);
      assert.ok(res < 1e-6, `residual ${res} at ${root.re}+${root.im}i`);
    }
  });
}

test('the output is readable: definitions first, then the roots', () => {
  const text = route('solve x^3 + a*x + b = 0 for x', {}).text;
  const lines = text.split('\n');
  assert.equal(lines.filter(l => /^x\d+ = /.test(l)).length, 3);
  assert.ok(lines[0].includes(' = '));
});
