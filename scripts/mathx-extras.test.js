'use strict';
// Quadratics with letters, factoring over fractions, probability, cross products, degrees, eigenvectors, AX = B. Run with: node --test scripts/mathx-extras.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../utils/mathx/extras');
const { route } = require('../utils/mathx/router');

test('quadratics with letters, by the formula', () => {
  assert.equal(route('solve x^2 = a for x').text, 'x = ±sqrt(a)');
  assert.equal(route('solve a*x^2 + b*x + c = 0 for x').text, 'x = (-b ± sqrt(b^2 - 4ac))/(2a)');
});

test('factoring over the fractions', () => {
  assert.equal(X.factorPoly('x^2 - 5x + 6').text, '(x - 2)(x - 3)');
  assert.equal(X.factorPoly('2x^2 + 4x - 6').text, '2(x - 1)(x + 3)');
  assert.equal(X.factorPoly('x^3 - 6x^2 + 11x - 6').text, '(x - 1)(x - 2)(x - 3)');
  assert.equal(X.factorPoly('x^2 + 1').text, '(x^2 + 1)');
  assert.equal(X.factorPoly('4x^2 - 1').text, '4(x - (1/2))(x + (1/2))');
});

test('probability', () => {
  assert.ok(Math.abs(X.binomialProb(10, 3, 0.5) - 0.1171875) < 1e-12);
  assert.ok(Math.abs(X.normalCdf(1.96, 0, 1) - 0.9750021) < 1e-6);
  assert.ok(Math.abs(X.poissonProb(2, 3) - 0.2240418) < 1e-6);
  assert.equal(route('binomial 10, 3, 0.5').text, '0.1171875');
});

test('cross products, degrees and AX = B', () => {
  assert.equal(route('cross (1,0,0), (0,1,0)').text, '(0, 0, 1)');
  assert.equal(route('cross (1,2,3), (4,5,6)').text, '(-3, 6, -3)');
  assert.equal(route('deg pi/2').text, '90°');
  assert.equal(route('matsolve [[1,2],[3,4]], [[5],[6]]').text, '[[-4], [9/2]]');
});

test('eigenvectors of a symmetric matrix', () => {
  const text = route('eigenvectors [[2,1],[1,2]]').text;
  assert.match(text, /λ = 3: \(0\.7071/);
  assert.match(text, /λ = 1: \(-0\.7071/);
});
