'use strict';
// Rate limit tests. Run with: node --test scripts/gan-rate.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter } = require('../utils/gan/rate-limit');

test('two messages every 2 seconds, and a wait time is given when it is too soon', () => {
  const rl = createRateLimiter();
  rl.record('u', 0);
  rl.record('u', 100);
  const soon = rl.check('u', 1000);
  assert.equal(soon.allowed, false);
  assert.match(soon.reason, /2 messages every 2 seconds/);
  assert.equal(rl.check('u', 2100).allowed, true);
});

test('no more than 20 messages per minute', () => {
  const rl = createRateLimiter();
  for (let i = 0; i < 20; i++) {
    const t = i * 2500; // every 2.5 seconds, so only the minute limit applies
    assert.equal(rl.check('u', t).allowed, true, `message ${i}`);
    rl.record('u', t);
  }
  const over = rl.check('u', 20 * 2500);
  assert.equal(over.allowed, false);
  assert.match(over.reason, /20 messages per minute/);
});

test('the limits apply per account, not across accounts', () => {
  const rl = createRateLimiter();
  rl.record('a', 0);
  assert.equal(rl.check('b', 500).allowed, true);
});

test('the hour limit stops a steady stream that stays under the minute limit', () => {
  const rl = createRateLimiter();
  let t = 0;
  for (let i = 0; i < 300; i++) {
    assert.equal(rl.check('u', t).allowed, true, `message ${i}`);
    rl.record('u', t);
    t += 11000; // one every 11 seconds: well under the minute limit, 300 in an hour
  }
  const over = rl.check('u', t);
  assert.equal(over.allowed, false);
  assert.match(over.reason, /300 messages per hour/);
});
