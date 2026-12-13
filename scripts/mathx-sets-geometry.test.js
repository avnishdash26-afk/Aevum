'use strict';
// Sets, quantifiers, images, ±, geometry, arrows and ⊥ ∥. Run with: node --test scripts/mathx-sets-geometry.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluate } = require('../utils/mathx/evaluator');

const text = src => {
  const r = evaluate(src, { zz: 1 }); // the numeric route, as the host version uses it
  assert.equal(r.ok, true, `${src}: ${r.error}`);
  return r.text;
};

test('set notation and the set operations ∪ ∩', () => {
  assert.equal(text('{1,2,3} ∪ {3,4}'), '{1, 2, 3, 4}');
  assert.equal(text('{1,2,3} ∩ {2,3,5}'), '{2, 3}');
  assert.equal(text('{1,2} = {2,1}'), 'true');
  assert.equal(text('∅'), '∅');
});

test('subsets ⊂ (proper) and ⊆ (or equal)', () => {
  assert.equal(text('{1,2} ⊂ {1,2,3}'), 'true');
  assert.equal(text('{1,2,3} ⊆ {1,2,3}'), 'true');
  assert.equal(text('{1,2,3} ⊂ {1,2,3}'), 'false');
  assert.equal(text('∅ ⊂ {1}'), 'true');
});

test('membership ∈ in a finite set and in number sets', () => {
  assert.equal(text('2 ∈ {1,2,3}'), 'true');
  assert.equal(text('5 ∈ {1,2,3}'), 'false');
  assert.equal(text('3 ∈ ℤ'), 'true');
});

test('number sets: ℕ ⊂ ℤ, and ℕ ∩ a finite set keeps the whole numbers', () => {
  assert.equal(text('ℕ ⊂ ℤ'), 'true');
  assert.equal(text('ℤ ⊂ ℕ'), 'false');
  assert.equal(text('ℕ ∩ {1,2.5,3}'), '{1, 3}');
});

test('∀ and ∃ over a finite set', () => {
  assert.equal(text('∀x∈{1,2,3} x>0'), 'true');
  assert.equal(text('∀x∈{1,2,3} x>1'), 'false');
  assert.equal(text('∃x∈{1,2,3} x=2'), 'true');
  assert.equal(text('∃x∈{1,2,3} x=7'), 'false');
});

test('∀ over an infinite set is refused, with a clear reason', () => {
  const r = evaluate('∀x∈ℕ x>0', { zz: 1 });
  assert.equal(r.ok, false);
  assert.match(r.error, /finite set/);
});

test('image: x∈S ↦ expression gives the set of results', () => {
  assert.equal(text('x∈{1,2,3} ↦ x^2'), '{1, 4, 9}');
});

test('± gives both answers as a set', () => {
  assert.equal(text('1 ± 2'), '{-1, 3}');
  assert.equal(text('±3'), '{-3, 3}');
});

test('geometry from coordinates', () => {
  assert.ok(Math.abs(evaluate('∠((1,0),(0,0),(0,1))', { zz: 1 }).value.re - Math.PI / 2) < 1e-9);
  assert.equal(text('△((0,0),(4,0),(0,3))'), '6');
  assert.equal(text('□((0,0),(2,0),(2,3),(0,3))'), '6');
  assert.ok(Math.abs(evaluate('○(2)', { zz: 1 }).value.re - 4 * Math.PI) < 1e-9);
});

test('⊥ and ∥ between vectors', () => {
  assert.equal(text('(1,0) ⊥ (0,5)'), 'true');
  assert.equal(text('(1,2) ⊥ (2,1)'), 'false');
  assert.equal(text('(1,2) ∥ (2,4)'), 'true');
  assert.equal(text('(1,2) ∥ (2,5)'), 'false');
});

test('arrows on true or false statements', () => {
  assert.equal(text('(1<2) → (2<1)'), 'false');
  assert.equal(text('(2<1) → (1<2)'), 'true');
  assert.equal(text('(1<2) ↔ (2<3)'), 'true');
});

test('∝ stays as written', () => {
  assert.equal(text('x ∝ y'), 'x ∝ y');
});

test('an integral can still be used on its own', () => {
  const r = evaluate('∫[0 to 1] x^2 dx', { zz: 1 });
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.value.re - 1 / 3) < 1e-6);
});
