'use strict';
// Integration by parts, exact trig values, identities, factoring with letters, systems with letters, truth tables. Run with: node --test scripts/mathx-more2.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { antiderivative } = require('../utils/mathx/calculus');
const { identitiesText } = require('../utils/mathx/identities');
const X = require('../utils/mathx/extras');
const { route } = require('../utils/mathx/router');

test('integration by parts for x times sin, cos and exp', () => {
  assert.equal(antiderivative('x*sin(x)').text, 'sin(x) - x*cos(x) + C');
  assert.equal(antiderivative('x*cos(2x)').text, '(1/4)*cos(2 * x) + (1/2)x*sin(2 * x) + C');
  assert.equal(antiderivative('x*exp(3x)').text, '((1/3)x - (1/9))*exp(3 * x) + C');
});

test('exact trig values at common angles', () => {
  assert.equal(identitiesText('sin(pi/6)'), '1 / 2');
  assert.equal(identitiesText('cos(pi)'), '-1');
  assert.equal(identitiesText('tan(pi/4)'), '1');
  assert.equal(identitiesText('sin(3*pi/2)'), '-1');
  assert.equal(identitiesText('sec(0)'), '1');
});

test('double angles and the other trig functions are written with sin and cos', () => {
  assert.equal(identitiesText('sin(2x)'), '2 * sin(x) * cos(x)');
  assert.equal(identitiesText('cos(2x)'), 'cos(x)^2 - sin(x)^2');
  assert.equal(identitiesText('tan(x)'), 'sin(x) / cos(x)');
});

test('factoring with letters', () => {
  assert.match(X.factorWithLetters('a*x^2 + b*x + c', 'x').text, /^a\(x - /);
  assert.equal(route('factor x^2 - 5x + 6').text, '(x - 2)(x - 3)');
});

test('linear systems with letters, by Cramer\'s rule', () => {
  assert.equal(route('solve x + y = a, x - y = b for x, y').text, 'x = (1/2)a + (1/2)b, y = -(1/2)b + (1/2)a');
  assert.match(route('solve a*x + b*y = 1, c*x + d*y = 2 for x, y').text, /^x = \(d - 2b\)\/\(da - bc\)/);
});

test('a system with no unique solution is said so', () => {
  const r = X.symbolicSystem(['a*x + b*y = 1', '2*a*x + 2*b*y = 2'], ['x', 'y']);
  assert.match(r.text, /no unique solution/);
});

test('truth tables with the words and the arrows', () => {
  const and = route('truth p and q').text.split('\n');
  assert.equal(and[and.length - 1].trim().endsWith('T'), true);
  assert.match(route('truth p => q').text, /F  F  →  T/);
  assert.match(route('truth p <=> q').text, /T  T  →  T/);
  assert.match(route('truth not (p or q)').text, /F  F  →  T/);
});

test('a truth table needs letters, and at most five', () => {
  assert.equal(route('truth 1 < 2').ok, false);
  assert.equal(route('truth 2 + 2').ok, false);
});
