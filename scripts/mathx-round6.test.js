'use strict';
// Nonlinear systems with two unknowns and letters, checked by putting numbers in. Run with: node --test scripts/mathx-round6.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { route } = require('../utils/mathx/router');
const { evaluate } = require('../utils/mathx/evaluator');
const E = require('../utils/mathx/engine');

// Puts numbers in for the letters, and returns the value of a formula.
const at = (text, letters) => {
  const vars = Object.fromEntries(Object.entries(letters).map(([k, v]) => [k, new E.C(v, 0)]));
  const r = evaluate(text, vars);
  assert.equal(r.ok, true, `${text}: ${r.error}`);
  return r.value.re;
};

// Each answer "x = …, y = …" as two numbers, for given letter values.
function solutionsAt(answer, letters) {
  return answer.split(' ; ').map(pair => {
    const parts = Object.fromEntries(pair.split(', ').map(p => {
      const i = p.indexOf(' = ');
      return [p.slice(0, i).trim(), p.slice(i + 3).trim()];
    }));
    return { x: at(parts.x, letters), y: at(parts.y, letters) };
  });
}

test('x·y = a and x + y = b: both equations hold for every answer', () => {
  const answer = route('solve x*y = a, x + y = b for x, y', {}).text;
  for (const letters of [{ a: 2, b: 3 }, { a: -5, b: -1 }, { a: 1, b: 4 }]) {  // real answers only
    const sols = solutionsAt(answer, letters);
    assert.equal(sols.length, 2);
    for (const { x, y } of sols) {
      assert.ok(Math.abs(x * y - letters.a) < 1e-9, `product for ${JSON.stringify(letters)}`);
      assert.ok(Math.abs(x + y - letters.b) < 1e-9, `sum for ${JSON.stringify(letters)}`);
    }
  }
});

test('x² + y² = a and x - y = b: both equations hold for every answer', () => {
  const answer = route('solve x^2 + y^2 = a, x - y = b for x, y', {}).text;
  for (const letters of [{ a: 2, b: 1 }, { a: 10, b: 2 }]) {
    const sols = solutionsAt(answer, letters);
    assert.equal(sols.length, 2);
    for (const { x, y } of sols) {
      assert.ok(Math.abs(x * x + y * y - letters.a) < 1e-9, `circle for ${JSON.stringify(letters)}`);
      assert.ok(Math.abs(x - y - letters.b) < 1e-9, `line for ${JSON.stringify(letters)}`);
    }
  }
});

test('a linear system with letters still gives one answer', () => {
  assert.equal(route('solve x + y = a, x - y = b for x, y', {}).text, 'x = (1/2)a + (1/2)b, y = -(1/2)b + (1/2)a');
});
