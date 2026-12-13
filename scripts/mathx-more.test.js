'use strict';
// Statistics, number theory, matrices, eigenvalues, inequalities, derivatives and the router. Run with: node --test scripts/mathx-more.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../utils/mathx/more');
const E = require('../utils/mathx/engine');
const { route } = require('../utils/mathx/router');

const mat = t => M.matrixFromText(t, E.parse(t).tree);

test('statistics: mean, median, mode, spread and quartiles', () => {
  const r = M.stats([1, 2, 3, 4, 4]).text;
  assert.match(r, /Mean: 2\.8/);
  assert.match(r, /Median: 3/);
  assert.match(r, /Mode: 4/);
  assert.match(r, /Quartiles: Q1 1\.5 · Q2 3 · Q3 4/);
});

test('primes and factorisation, including large numbers', () => {
  assert.equal(M.isPrime(97n), true);
  assert.equal(M.isPrime(3000000021n), false);
  assert.equal(M.isPrime(2n ** 61n - 1n), true);
  assert.equal(M.showFactors(M.factorize(360n)), '2^3 × 3^2 × 5');
  assert.equal(M.showFactors(M.factorize(600851475143n)), '71 × 839 × 1471 × 6857');
  assert.equal(M.showFactors(M.factorize(2n ** 64n + 1n)), '274177 × 67280421310721');
});

test('totient, divisors, modular powers and inverses, combinations', () => {
  assert.equal(M.totient(36n).toString(), '12');
  assert.equal(M.divisors(12n).map(String).join(','), '1,2,3,4,6,12');
  assert.equal(M.powMod(2n, 10n, 1000n).toString(), '24');
  assert.equal(M.modInverse(3n, 11n).toString(), '4');
  assert.equal(M.modInverse(2n, 4n), null);
  assert.equal(M.binomial(10n, 3n).toString(), '120');
});

test('an exact inverse, rank and determinant', () => {
  const A = mat('[[1,2],[3,4]]');
  assert.equal(M.showQM(M.matrixInverse(A)), '[[-2, 1], [3/2, -1/2]]');
  assert.equal(M.matrixRank(A), 2);
  assert.equal(M.matrixRank(mat('[[1,2],[2,4]]')), 1);
  assert.equal(M.matrixInverse(mat('[[1,2],[2,4]]')), null);
});

test('eigenvalues, real and complex', () => {
  assert.deepEqual(M.eigenvalues(mat('[[2,0],[0,3]]')).map(M.showComplex), ['2', '3']);
  assert.deepEqual(M.eigenvalues(mat('[[0,1],[-1,0]]')).map(M.showComplex), ['-i', 'i']);
  assert.deepEqual(M.eigenvalues(mat('[[2,0,0],[0,3,4],[0,4,9]]')).map(M.showComplex), ['1', '2', '11']);
});

test('inequalities give intervals, with the roots included for ≤ and ≥', () => {
  assert.equal(M.inequality('x^2 - 4 > 0').text, '(-∞, -2) ∪ (2, ∞)');
  assert.equal(M.inequality('x^2 - 4 <= 0').text, '[-2, 2]');
  assert.equal(M.inequality('x^2 + 1 > 0').text, '(-∞, ∞)');
  assert.equal(M.inequality('x^2 < 0').text, '∅ (no solution)');
  assert.equal(M.inequality('(x-1)*(x-3) >= 0').text, '(-∞, 1] ∪ [3, ∞)');
});

test('the derivative of a polynomial', () => {
  assert.equal(M.derivative('x^3 - 2x').text, 'd/dx = 3x^2 - 2');
});

test('the router runs each word and returns a clear error otherwise', () => {
  assert.equal(route('factor 360').text, '2^3 × 3^2 × 5');
  assert.equal(route('prime 97').text, 'prime');
  assert.equal(route('ncr 10, 3').text, '120');
  assert.equal(route('npr 5, 2').text, '20');
  assert.equal(route('inverse [[1,2],[3,4]]').text, '[[-2, 1], [3/2, -1/2]]');
  assert.equal(route('rank [[1,2],[2,4]]').text, '1');
  assert.equal(route('diff x^3-2x').text, 'd/dx = 3x^2 - 2');
  assert.equal(route('x^2 - 4 >= 0').text, '(-∞, -2] ∪ [2, ∞)');
  assert.equal(route('2 < 3').text, 'true');
  assert.equal(route('factor 1/2').ok, false);
  assert.equal(route('modinv 2, 4').ok, false);
});

test('whole numbers have no size limit in the router', () => {
  assert.equal(route('factor 2^64+1').text, '274177 × 67280421310721');
});
