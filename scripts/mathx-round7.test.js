'use strict';
// Systems of three unknowns with letters, checked by putting numbers in. Run with: node --test scripts/mathx-round7.test.js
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

test('x + y + z = a, x - y = b, x·z = c: all three equations hold for both answers', () => {
  const answer = route('solve x + y + z = a, x - y = b, x*z = c for x, y, z', {}).text;
  const letters = { a: 4, b: 1, c: 1 };
  const sols = answer.split(' ; ').map(pair => {
    const parts = Object.fromEntries(pair.split(', ').map(p => {
      const i = p.indexOf(' = ');
      return [p.slice(0, i).trim(), p.slice(i + 3).trim()];
    }));
    return { x: at(parts.x, letters), y: at(parts.y, letters), z: at(parts.z, letters) };
  });
  assert.equal(sols.length, 2);
  for (const { x, y, z } of sols) {
    assert.ok(Math.abs(x + y + z - 4) < 1e-9, 'sum');
    assert.ok(Math.abs(x - y - 1) < 1e-9, 'difference');
    assert.ok(Math.abs(x * z - 1) < 1e-9, 'product');
  }
});

test('a two-unknown system still works through the same solver', () => {
  const answer = route('solve x*y = a, x + y = b for x, y', {}).text;
  assert.equal(answer.split(' ; ').length, 2);
});
