'use strict';
// Stage 2 tests: sample messages for the filter. Run with: node --test scripts/gan-filter.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../utils/gan/filter');
const { normalize } = require('../utils/gan/normalize');

const ALLOW = [
  'good morning everyone',
  'anyone watched the cricket match today?',
  'my favourite number is 42',
  'the score was 5 to 3',
  'I love this server, the bots here are fun',
  'what is your favourite movie?',
  'lets talk about the call of duty update',
  'I went to a café on Monday'
];
const FLAG = [
  'dm me',
  'i live in delhi',
  'my real name is ravi',
  'im on instagram',
  'my id is nobody'
];
const BLOCK = [
  'add me on insta john',
  'my insta is abc',
  'call 98765 43210',
  'john@gmail.com',
  'mail john at gmail dot com',
  '@johnny is my handle',
  'my id 123456789012345678',
  'i n s t a g r a m: @abc',
  'my 1nsta is abc',
  'https://discord.gg/abcd',
  'message me on t.me/john'
];

test('normal chat is allowed', () => {
  for (const text of ALLOW) {
    const r = analyze(text);
    assert.equal(r.decision, 'allow', `"${text}" scored ${r.score}: ${r.reasons.map(x => x.id)}`);
  }
});

test('borderline messages are flagged for review', () => {
  for (const text of FLAG) {
    const r = analyze(text);
    assert.equal(r.decision, 'flag', `"${text}" scored ${r.score}: ${r.reasons.map(x => x.id)}`);
  }
});

test('clear identity leaks are blocked', () => {
  for (const text of BLOCK) {
    const r = analyze(text);
    assert.equal(r.decision, 'block', `"${text}" scored ${r.score}: ${r.reasons.map(x => x.id)}`);
  }
});

test('invisible characters cannot hide a leak', () => {
  const r = analyze('dm\u200B me\u200D');
  assert.equal(r.decision, 'flag');
  assert.equal(normalize('in\u200Bsta').plain.includes('\u200B'), false);
});

test('lookalike letters from other alphabets are mapped before checking', () => {
  // The first letter is Cyrillic "а", which looks like a Latin "a"
  const r = analyze('аdd me');
  assert.equal(r.decision, 'flag');
  assert.ok(r.reasons.some(x => x.id === 'contact-request'));
});

test('spaced-out words are caught', () => {
  const r = analyze('i n s t a g r a m: @abc');
  assert.equal(r.decision, 'block');
  assert.ok(r.reasons.some(x => x.id === 'platform-strong'));
});

test('each rule counts once, and the score is capped at 100', () => {
  const r = analyze('add me, dm me, msg me, text me, call me, find me, follow me, hit me up, message me');
  assert.equal(r.reasons.filter(x => x.id === 'contact-request').length, 1);
  assert.ok(r.score <= 100);
});

test('the result explains the decision', () => {
  const r = analyze('add me on insta john');
  assert.ok(r.reasons.length >= 2);
  assert.ok(r.reasons.every(x => x.label && x.weight > 0));
});
