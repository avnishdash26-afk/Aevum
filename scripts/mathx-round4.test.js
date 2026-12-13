'use strict';
// Integrals of polynomials times ln x (checked by differentiating), equations with letters in power, exp and ln forms, implicit and parametric graphs. Run with: node --test scripts/mathx-round4.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { antiderivative } = require('../utils/mathx/calculus');
const { compileNumeric } = require('../utils/mathx/evaluator');
const { route } = require('../utils/mathx/router');
const { svgForSpec, svgForImplicit, svgForParametric } = require('../utils/mathx/graph');
const E = require('../utils/mathx/engine');

function checkAntiderivative(integrand, points = [0.4, 1.2, 2.5]) {
  const F = compileNumeric(antiderivative(integrand).text.replace(/\s*\+ C$/, ''));
  const f = compileNumeric(integrand);
  for (const x of points) {
    const h = 1e-6;
    const dF = (F({ x: new E.C(x + h, 0) }).re - F({ x: new E.C(x - h, 0) }).re) / (2 * h);
    const target = f({ x: new E.C(x, 0) }).re;
    assert.ok(Math.abs(dF - target) < 1e-5, `${integrand} at ${x}: derivative ${dF}, integrand ${target}`);
  }
}

test('integrals of polynomials times ln x are correct (checked by differentiating)', () => {
  for (const t of ['x^2*ln(x)', '(x+1)*ln(x)', 'x*ln(x)', 'ln(x)', '3x^3*ln(x)']) checkAntiderivative(t);
});

test('equations with letters in power form', () => {
  assert.equal(route('solve x^2 = a for x', {}).text, 'x = ±sqrt(a)');
  assert.equal(route('solve x^4 = b for x', {}).text, 'x = ±(b)^(1/4)');
  assert.match(route('solve x^3 = a for x', {}).text, /^x = \(a\)\^\(1\/3\)/);
});

test('equations with letters in exp and ln form', () => {
  assert.equal(route('solve exp(a*x) = b for x', {}).text, 'x = (ln(b))/a');
  assert.equal(route('solve exp(x) = b for x', {}).text, 'x = (ln(b))');
  assert.equal(route('solve ln(a*x) = b for x', {}).text, 'x = (exp(b))/a');
});

test('the router tells the three kinds of graph apart', () => {
  assert.equal(route('graph y = sin(x) from -6 to 6', {}).graph.kind, 'function');
  assert.equal(route('graph x^2 + y^2 = 4', {}).graph.kind, 'implicit');
  assert.equal(route('graph (cos t, sin t) for t from 0 to 2pi', {}).graph.kind, 'parametric');
});

test('an implicit graph draws the curve as a path', () => {
  const svg = svgForImplicit('x^2 + y^2', '4', -3, 3);
  assert.match(svg, /<path d="M/);
  assert.ok(svg.length > 1000);
});

test('a parametric graph draws the curve as a path', () => {
  const svg = svgForParametric('cos(t)', 'sin(t)', 0, 2 * Math.PI);
  assert.match(svg, /<path d="M/);
});

test('every graph kind can be drawn from its spec', () => {
  for (const t of ['graph y = x^2 from -5 to 5', 'graph x^2 + y^2 = 4', 'graph (cos t, sin t) for t from 0 to 2pi']) {
    const spec = route(t, {}).graph;
    assert.match(svgForSpec(spec), /<svg/);
  }
});
