'use strict';
// Simplifying, systems of equations, and far roots. Run with: node --test scripts/mathx-algebra.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { simplify } = require('../utils/mathx/poly');
const { solveSystem } = require('../utils/mathx/system');
const { solveEquation } = require('../utils/mathx/solver');

const simp = t => { const r = simplify(t); assert.equal(r.ok, true, `${t}: ${r.error}`); return r.text; };

test('simplify expands and collects like terms', () => {
  assert.equal(simp('(x+1)^2'), 'x^2 + 2x + 1');
  assert.equal(simp('x^2 + 2x + 1 - x^2'), '2x + 1');
  assert.equal(simp('2(x+3)'), '2x + 6');
  assert.equal(simp('(x+y)^2'), 'x^2 + 2xy + y^2');
});

test('simplify cancels common factors of one letter', () => {
  assert.equal(simp('(x^2-1)/(x-1)'), 'x + 1');
  assert.equal(simp('(x^2-4)/(x-2)'), 'x + 2');
  assert.equal(simp('(x^2+x)/x'), 'x + 1');
  assert.equal(simp('3x/6'), '(1/2)x');
});

test('simplify keeps a fraction that cannot be cancelled', () => {
  assert.equal(simp('1/(x+1)'), '1/(x + 1)');
  assert.equal(simp('x^3 - 1'), 'x^3 - 1');
});

test('simplify refuses things that are not algebra', () => {
  assert.equal(simplify('sin(x)+x').ok, false);
  assert.equal(simplify('2+3').ok, false);
});

test('a linear system is solved exactly', () => {
  assert.equal(solveSystem(['x+y=3', 'x-y=1']).text, 'x = 2, y = 1');
  assert.equal(solveSystem(['x+y+z=6', 'x-y=0', 'x+z=4']).text, 'x = 2, y = 2, z = 2');
});

test('a system with fractions shows the exact answer', () => {
  assert.match(solveSystem(['2x+3y=7', 'x-y=-1']).text, /^x = 4\/5/);
});

test('a system with no solution, and one with infinitely many', () => {
  assert.match(solveSystem(['x+y=1', 'x+y=2']).text, /no solution/);
  assert.match(solveSystem(['x+y=1', '2x+2y=2']).text, /infinitely many/);
});

test('a non-linear system is solved by numbers, with all its solutions', () => {
  const text = solveSystem(['x^2+y^2=25', 'x-y=1']).text;
  assert.match(text, /x = 4, y = 3/);
  assert.match(text, /x = -3, y = -4/);
});

test('a product and a sum give both pairs', () => {
  const text = solveSystem(['x*y=6', 'x+y=5']).text;
  assert.match(text, /x = 3, y = 2/);
  assert.match(text, /x = 2, y = 3/);
});

test('roots far away are found', () => {
  assert.equal(solveEquation('x - 1000000 = 0').text, 'x = 1000000');
  const far = solveEquation('x^2 - 10000000000 = 0').text.split(', ').sort();
  assert.deepEqual(far, ['x = -100000', 'x = 100000']);
});
