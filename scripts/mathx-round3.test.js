'use strict';
// Integration of polynomials times sin, cos or exp (checked by differentiating), set-builder notation, complex eigenvectors, four unknowns, linear inequalities with letters. Run with: node --test scripts/mathx-round3.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { antiderivative } = require('../utils/mathx/calculus');
const { compileNumeric } = require('../utils/mathx/evaluator');
const { route } = require('../utils/mathx/router');
const X = require('../utils/mathx/extras');
const E = require('../utils/mathx/engine');
const M = require('../utils/mathx/more');

// The derivative of the antiderivative, by a small step, must equal the integrand.
function checkAntiderivative(integrand, points = [-1.1, -0.3, 0.4, 1.2]) {
  const F = compileNumeric(antiderivative(integrand).text.replace(/\s*\+ C$/, ''));
  const f = compileNumeric(integrand);
  for (const x of points) {
    const h = 1e-6;
    const dF = (F({ x: new E.C(x + h, 0) }).re - F({ x: new E.C(x - h, 0) }).re) / (2 * h);
    const target = f({ x: new E.C(x, 0) }).re;
    assert.ok(Math.abs(dF - target) < 1e-5, `${integrand} at ${x}: derivative ${dF}, integrand ${target}`);
  }
}

test('integration of polynomials times sin, cos and exp is correct (checked by differentiating)', () => {
  for (const t of ['x^2*sin(x)', 'x*cos(2x)', 'x*sin(x)', 'x*exp(x)', 'x^2*exp(3x)', 'x^3*cos(x)', 'x^2*cos(x)', '2x*sin(3x)']) checkAntiderivative(t);
});

test('the terms of an integral read cleanly', () => {
  assert.equal(antiderivative('x*sin(x)').text, 'sin(x) - x*cos(x) + C');
});

test('set-builder notation: membership is checked by the rule', () => {
  assert.equal(route('3 ∈ {x | x > 2}', {}).text, 'true');
  assert.equal(route('1 ∈ {x | x > 2}', {}).text, 'false');
  assert.equal(route('4 ∈ {x | x^2 = 16}', {}).text, 'true');
});

test('complex eigenvectors satisfy A v = λ v', () => {
  const A = [[0, -1], [1, 0]];
  const z = new E.C(0, 1);
  const v = X.eigenvectorComplex(A, z);
  for (let i = 0; i < 2; i++) {
    const Av = v[i === 0 ? 0 : 1];
    const lhs = E.add(E.mul(new E.C(A[i][0], 0), v[0]), E.mul(new E.C(A[i][1], 0), v[1]));
    const rhs = E.mul(z, v[i]);
    assert.ok(E.absC(E.sub(lhs, rhs)) < 1e-9, `row ${i}`);
    void Av;
  }
});

test('a system with four unknowns, by Cramer\'s rule', () => {
  assert.equal(route('solve a*x = 1, b*y = 2, c*z = 3, d*w = 4 for x, y, z, w', {}).text,
    'x = 1/a, y = 2/b, z = 3/c, w = 4/d');
});

test('linear inequalities with letters split into cases by the sign of the letter', () => {
  const text = route('a*x + b > 0', {}).text;
  assert.match(text, /if a > 0: x > -b\/a/);
  assert.match(text, /if a < 0: x < -b\/a/);
  assert.match(text, /if a = 0/);
});

test('the matrix helpers still agree', () => {
  assert.equal(M.matrixRank(M.matrixFromText('[[1,0],[0,1]]', E.parse('[[1,0],[0,1]]').tree)), 2);
});
