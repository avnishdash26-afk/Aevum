'use strict';
// Values before the | and equation solving. Run with: node --test scripts/mathx-solver.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../utils/mathx/evaluator');
const { solveEquation } = require('../utils/mathx/solver');
const { parseInput } = require('../utils/mathx/input');

test('values before the | are read as name=value pairs, separated by commas', () => {
  const p = parseInput('x=2, y=3 | x^2 + y');
  assert.deepEqual(p.given.map(g => [g.name, g.valueText]), [['x', '2'], ['y', '3']]);
  assert.equal(p.body, 'x^2 + y');
});

test('a value can be a bracketed pair without splitting it', () => {
  const p = parseInput('v=(1, 2), k=3 | v+k');
  assert.deepEqual(p.given.map(g => g.valueText), ['(1, 2)', '3']);
});

test('a | with no name=value before it stays part of the formula', () => {
  const p = parseInput('|-3| + 1');
  assert.deepEqual(p.given, []);
  assert.equal(p.body, '|-3| + 1');
});

test('a bad value is reported', () => {
  assert.throws(() => parseInput('2=x | x'), /is not a value/);
});

test('a formula with values gives the value of the formula', () => {
  const p = parseInput('x=2, y=3 | x^2 + y');
  const vars = {};
  for (const g of p.given) vars[g.name] = evaluate(g.valueText).value;
  assert.equal(evaluate(p.body, vars).text, '7');
});

test('values stay for that command only', () => {
  const first = evaluate('x+1', { x: evaluate('5').value });
  assert.equal(first.text, '6');
  assert.equal(evaluate('x+1').ok, false, 'x is not remembered after the command');
});

test('solving a quadratic gives both roots', () => {
  const r = solveEquation('x^2 - 5x + 6 = 0');
  assert.equal(r.ok, true);
  assert.deepEqual(r.roots.map(z => Math.round(z.re * 1e9) / 1e9).sort(), [2, 3]);
  assert.equal(r.text, 'x = 2, x = 3');
});

test('complex roots are found and written as i', () => {
  assert.equal(solveEquation('x^2 + 1 = 0').text, 'x = -i, x = i');
  const pair = solveEquation('x^2 - 2x + 5 = 0').text.split(', ').sort();
  assert.deepEqual(pair, ['x = 1 + 2i', 'x = 1 - 2i']);
});

test('a cube root of unity has one real and two complex roots', () => {
  const r = solveEquation('x^3 - 1 = 0');
  assert.equal(r.roots.length, 3);
});

test('a linear equation solves to its value', () => {
  assert.equal(solveEquation('2x + 3 = 7').text, 'x = 2');
});

test('solving for another unknown', () => {
  assert.equal(solveEquation('y^2 = 4', 'y').text, 'y = -2, y = 2');
});

test('values given before a solve are used by it', () => {
  const r = solveEquation('x^2 - y = 0', 'x', { y: evaluate('9').value });
  assert.equal(r.text, 'x = -3, x = 3');
});

test('an equation that does not depend on the unknown is refused', () => {
  const r = solveEquation('x = x');
  assert.equal(r.ok, false);
  assert.match(r.error, /does not depend/);
});

test('an equation without one = is refused', () => {
  assert.equal(solveEquation('x^2 - 4').ok, false);
});

test('a long list of roots is shortened', () => {
  const r = solveEquation('sin(x) = 0');
  assert.match(r.text, /and \d+ more$/);
});
