'use strict';
// Exact arithmetic tests. Run with: node --test scripts/mathx-exact.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../utils/mathx/evaluator');

const text = src => {
  const r = evaluate(src);
  assert.equal(r.ok, true, `${src}: ${r.error}`);
  return r.text;
};

test('fractions add, subtract, multiply and divide exactly', () => {
  assert.match(text('1/3+1/6'), /^1\/2 ≈/);
  assert.match(text('1/2 - 1/3'), /^1\/6 ≈/);
  assert.match(text('2/3 * 3/4'), /^1\/2 ≈/);
  assert.equal(text('(1/2) ÷ (1/4)'), '2');
});

test('decimals are exact, so 0.1 + 0.2 is 3/10, not a rounding error', () => {
  assert.match(text('0.1+0.2'), /^3\/10 ≈ 0\.3$/);
});

test('integer powers are exact, including negative powers', () => {
  assert.equal(text('2^10'), '1024');
  assert.match(text('2^-2'), /^1\/4 ≈/);
  assert.equal(text('(2/3)^2'), '4/9 ≈ 0.4444444444');
});

test('large factorials are exact', () => {
  assert.equal(text('20!'), '2432902008176640000');
});

test('whole-number functions are exact', () => {
  assert.equal(text('gcd(12,18)'), '6');
  assert.equal(text('lcm(4,6)'), '12');
  assert.equal(text('mod(-7,3)'), '2');
  assert.equal(text('floor(-2.5)'), '-3');
  assert.equal(text('ceil(-2.5)'), '-2');
  assert.equal(text('√16'), '4');
});

test('determinants of fractions are exact', () => {
  assert.match(text('det([[1/2,1/3],[1,1]])'), /^1\/6 ≈/);
  assert.equal(text('det([[1,2],[3,4]])'), '-2');
});

test('vectors and matrices of fractions stay exact', () => {
  assert.equal(text('[[1,2],[3,4]]'), '[[1, 2], [3, 4]]');
  assert.equal(text('(1/2, 1/3)*6'), '(3, 2)');
});

test('exact results are still numbers for the rest of the system', () => {
  const r = evaluate('1/3+1/6');
  assert.equal(r.exact, true);
  assert.ok(Math.abs(r.value.re - 0.5) < 1e-12);
});

test('symbols that are not exact still use the numeric engine', () => {
  const r = evaluate('2π');
  assert.equal(r.ok, true);
  assert.equal(r.exact, undefined);
  assert.ok(Math.abs(r.value.re - 2 * Math.PI) < 1e-9);
});

test('division by zero is still reported exactly', () => {
  const r = evaluate('1/0');
  assert.equal(r.ok, false);
  assert.match(r.error, /division by zero/);
});
