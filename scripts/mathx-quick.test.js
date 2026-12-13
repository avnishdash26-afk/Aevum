'use strict';
// The small commands: each one builds the right formula and gives the right answer. Run with: node --test scripts/mathx-quick.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { QUICK } = require('../utils/mathx/quick');
const { route } = require('../utils/mathx/router');

const answer = (name, args) => route(QUICK[name].build(args, QUICK[name].usage), {});

test('powers and roots', () => {
  assert.equal(answer('sq', ['5']).text, '25');
  assert.equal(answer('sqrt', ['16']).text, '4');
  assert.equal(answer('cube', ['3']).text, '27');
  assert.equal(answer('cbrt', ['27']).text, '3');
  assert.equal(answer('root', ['3', '27']).text, '3');
  assert.equal(answer('pow', ['2', '10']).text, '1024');
});

test('trig works in degrees unless rad is given', () => {
  assert.equal(answer('sin', ['30']).text, '0.5');
  assert.equal(answer('cos', ['60']).text, '0.5');
  assert.equal(answer('tan', ['45']).text, '1');
  assert.equal(answer('sin', ['1', 'rad']).text, '0.8414709848');
});

test('conversions and logs', () => {
  assert.equal(answer('deg', ['pi/2']).text, '90');
  assert.equal(answer('log', ['1000']).text, '3');
  assert.equal(answer('ln', ['e']).text, '1');
});

test('whole numbers', () => {
  assert.equal(answer('gcd', ['12', '18']).text, '6');
  assert.equal(answer('lcm', ['4', '6']).text, '12');
  assert.equal(answer('prime', ['97']).text, 'prime');
  assert.equal(answer('factor', ['360']).text, '2^3 × 3^2 × 5');
  assert.equal(answer('fact', ['6']).text, '720');
  assert.equal(answer('ncr', ['10', '3']).text, '120');
});

test('percent and rounding', () => {
  assert.equal(answer('percent', ['25 of 80']).text, '20');
  assert.equal(answer('floor', ['3.7']).text, '3');
  assert.equal(answer('ceil', ['3.2']).text, '4');
});

test('a wrong input gives the usage, not a crash', () => {
  assert.throws(() => QUICK.gcd.build(['12'], QUICK.gcd.usage), /Usage/);
  assert.throws(() => QUICK.sq.build([], QUICK.sq.usage), /Usage/);
});
