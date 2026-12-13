'use strict';
// Identities, antiderivatives, solving for letters, graphs, eigenvalues up to 6×6, and the router. Run with: node --test scripts/mathx-next.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { identitiesText } = require('../utils/mathx/identities');
const { antiderivative, solveForLetter } = require('../utils/mathx/calculus');
const { svgFor, sample } = require('../utils/mathx/graph');
const M = require('../utils/mathx/more');
const E = require('../utils/mathx/engine');
const { route } = require('../utils/mathx/router');

const mat = t => M.matrixFromText(t, E.parse(t).tree);

test('trig and log identities', () => {
  assert.equal(identitiesText('sin(x)^2 + cos(x)^2'), '1');
  assert.equal(identitiesText('1 - sin(x)^2'), 'cos(x)^2');
  assert.equal(identitiesText('sin(-x)'), '-sin(x)');
  assert.equal(identitiesText('ln(e^x)'), 'x');
  assert.equal(identitiesText('exp(ln(x))'), 'x');
  assert.equal(identitiesText('ln(2*x)'), 'ln(2) + ln(x)');
});

test('simplify uses the identities', () => {
  assert.equal(route('simplify sin(x)^2 + cos(x)^2').text, '1');
  assert.equal(route('simplify (x^2-1)/(x-1)').text, 'x + 1');
});

test('antiderivatives of polynomials, and of the table functions', () => {
  assert.equal(antiderivative('x^2').text, '(1/3)x^3 + C');
  assert.equal(antiderivative('3x^2 - 2x + 5').text, 'x^3 - x^2 + 5x + C');
  assert.equal(antiderivative('1/x').text, 'ln|x| + C');
  assert.equal(antiderivative('sin(x)').text, '-cos(x) + C');
  assert.equal(antiderivative('exp(2x)').text, '(1/2)*exp(2 * x) + C');
  assert.equal(antiderivative('ln(x)').text, 'x*ln|x| - x + C');
});

test('antiderivatives say clearly what is not in the table', () => {
  const r = antiderivative('x*ln(x)*exp(x)');
  assert.equal(r.ok, false);
  assert.match(r.error, /not in my table/);
});

test('solving for a letter', () => {
  assert.equal(solveForLetter('a*x = 2', 'x').text, 'x = 2/a');
  assert.equal(solveForLetter('x/a = 3', 'x').text, 'x = 3a');
  assert.equal(solveForLetter('a*x + b = 0', 'x').text, 'x = -b/a');
  assert.equal(solveForLetter('a*x - b = c', 'x').text, 'x = (b + c)/a');
});

test('solving for a letter refuses a power of the unknown', () => {
  assert.equal(solveForLetter('x^2 = a', 'x').ok, false);
});

test('graphs sample the function and draw an SVG picture', () => {
  const pts = sample('x^2', -5, 5, 10);
  assert.equal(pts.length, 11);
  assert.equal(pts[5][1], 0);
  const svg = svgFor('sin(x)', -6, 6);
  assert.match(svg, /<svg/);
  assert.match(svg, /<path d="M/);
});

test('a graph with no real values is refused', () => {
  assert.throws(() => svgFor('sqrt(-x^2 - 1)', -2, 2), /no real values/);
});

test('eigenvalues of 4×4, 5×5 and 6×6 matrices with known values are accurate', () => {
  for (const n of [4, 5, 6]) {
    const rows = [];
    for (let i = 0; i < n; i++) {
      const r = [];
      for (let j = 0; j < n; j++) r.push(i === j ? 2 : Math.abs(i - j) === 1 ? -1 : 0);
      rows.push(r);
    }
    const got = M.eigenvalues(mat('[' + rows.map(r => '[' + r.join(',') + ']').join(',') + ']')).map(z => z.re).sort((a, b) => a - b);
    const want = [];
    for (let k = 1; k <= n; k++) want.push(2 - 2 * Math.cos((k * Math.PI) / (n + 1)));
    want.sort((a, b) => a - b);
    got.forEach((g, i) => assert.ok(Math.abs(g - want[i]) < 1e-9, `${n}×${n} eigenvalue ${i}`));
  }
});

test('repeated eigenvalues come out as one value', () => {
  assert.deepEqual(M.eigenvalues(mat('[[2,0,0,0],[0,2,0,0],[0,0,5,0],[0,0,0,-1]]')).map(M.showComplex), ['-1', '2', '5']);
});

test('the router runs the new words', () => {
  assert.equal(route('integrate x^2').text, '(1/3)x^3 + C');
  assert.equal(route('solve a*x = 2 for x').text, 'x = 2/a');
  assert.equal(route('graph y = x^2 from -5 to 5').graph.lo, -5);
  assert.equal(route('graph sin(x)').graph.hi, 10);
});
