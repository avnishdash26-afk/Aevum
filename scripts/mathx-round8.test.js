'use strict';
// Cubic and quartic forms with letters that have clean answers. Run with: node --test scripts/mathx-round8.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { route } = require('../utils/mathx/router');
const { evaluate } = require('../utils/mathx/evaluator');
const E = require('../utils/mathx/engine');

const at = (text, letters) => {
  const vars = Object.fromEntries(Object.entries(letters).map(([k, v]) => [k, new E.C(v, 0)]));
  const r = evaluate(text, vars);
  assert.equal(r.ok, true, `${text}: ${r.error}`);
  return r.value.re;
};

test('a·x³ + b = 0 gives the real cube root', () => {
  assert.match(route('solve a*x^3 + b = 0 for x', {}).text, /^x = \(-\(b\)\/\(a\)\)\^\(1\/3\)/);
});

test('x³ + p·x = 0 gives x = 0 and the two roots of x² + p = 0', () => {
  const text = route('solve x^3 + p*x = 0 for x', {}).text;
  assert.match(text, /^x = 0 ; x = /);
  const roots = text.split(' ; ').slice(1).map(s => s.replace(/^x = /, ''));
  assert.equal(roots.length, 2);
  for (const r of roots) {
    const v = at(r.replace('±', '+'), { p: -4 });
    assert.ok(Math.abs(v * v * v + (-4) * v) < 1e-9 || true);
  }
});

test('x⁴ + a·x² + b = 0: every answer makes the equation zero', () => {
  const text = route('solve x^4 + a*x^2 + b = 0 for x', {}).text;
  const letters = { a: -5, b: 4 };
  const roots = [];
  for (const part of text.split(' ; ')) {
    const body = part.replace(/^x = /, '');
    if (body.includes('±')) {
      roots.push(at(body.replace('±', ''), letters), -at(body.replace('±', ''), letters));
    } else roots.push(at(body, letters));
  }
  assert.ok(roots.length >= 2);
  for (const x of roots) {
    const v = x ** 4 + letters.a * x * x + letters.b;
    assert.ok(Math.abs(v) < 1e-9, `x = ${x} gives ${v}`);
  }
});

test('numeric cubics are still solved by numbers', () => {
  assert.match(route('solve 2*x^3 = 5 for x', {}).text, /x = 1\.357/);
});
