'use strict';
// Stage 3 tests (part 1): message layouts and the send queue. Run with: node --test scripts/gan-relay.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { splitText, messageContainer, TEXT_LIMIT } = require('../utils/gan/containers');
const { createQueue } = require('../utils/gan/queue');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gan-relay-'));
const noSleep = async () => {};
const textsOf = c => c.components.flatMap(b => (b.type === 9 ? b.components : [b])).filter(b => b.type === 10).map(b => b.content);

test('a long message is split into parts that each fit, and nothing is lost', () => {
  const body = 'word '.repeat(2000);
  const parts = splitText(body);
  assert.ok(parts.length > 1);
  assert.ok(parts.every(p => p.length <= TEXT_LIMIT));
  assert.equal(parts.join(' ').replace(/\s+/g, ' ').trim(), body.trim().replace(/\s+/g, ' '));
});

test('a relayed message is one coloured container with the anonymous ID, the text and the message number', () => {
  const c = messageContainer({ anonId: 'Anonymous-9823', seq: 7, text: 'hello there', at: '2026-11-13 10:00' });
  assert.equal(c.type, 17);
  assert.equal(c.accent_color, require('../utils/gan/containers').colorFor('Anonymous-9823'));
  const texts = textsOf(c);
  assert.match(texts[0], /Anonymous-9823/);
  assert.ok(texts.some(t => t === 'hello there'));
  assert.ok(texts.some(t => /Message #7/.test(t)));
});

test('the reply quote appears right under the author line, and the admin line shows the real account', () => {
  const c = messageContainer({ anonId: 'Anonymous-1', seq: 2, text: 'hi', replyQuote: 'earlier text', extra: 'Real account `123`', at: 'now' });
  const texts = textsOf(c);
  assert.equal(texts[1], '> -# earlier text');
  assert.equal(texts[2], '-# Real account `123`');
});

test('a long message keeps all its text in one container, in several text blocks', () => {
  const c = messageContainer({ anonId: 'Anonymous-5', seq: 3, text: 'a'.repeat(9000), at: 'now' });
  const bodyBlocks = textsOf(c).filter(t => /^a+$/.test(t));
  assert.ok(bodyBlocks.length >= 3);
  assert.equal(bodyBlocks.join('').length, 9000);
});

test('jobs for one channel run in the order they were added', async () => {
  const dir = tempDir();
  const done = [];
  const queue = createQueue({ dir, minGapMs: 0, sleep: noSleep, send: async job => { done.push(job.payload); } });
  await queue.enqueue({ channelId: 'C1', action: 'send', payload: 1 });
  await queue.enqueue({ channelId: 'C1', action: 'edit', payload: 2 });
  await queue.enqueue({ channelId: 'C1', action: 'delete', payload: 3 });
  await queue.idle();
  assert.deepEqual(done, [1, 2, 3]);
  assert.equal(queue.pending(), 0);
});

test('the queue is saved to disk, so unfinished jobs resume after a restart', async () => {
  const dir = tempDir();
  const before = createQueue({ dir, minGapMs: 0, sleep: noSleep, send: () => new Promise(() => {}) });
  await before.enqueue({ channelId: 'C2', action: 'send', payload: 'a' });
  assert.equal(before.pending(), 1);
  const sent = [];
  const after = createQueue({ dir, minGapMs: 0, sleep: noSleep, send: async job => { sent.push(job.payload); } });
  after.resume();
  await after.idle();
  assert.deepEqual(sent, ['a']);
  assert.equal(after.pending(), 0);
});

test('a rate-limited job waits and is sent later, and other channels are not held up', async () => {
  const dir = tempDir();
  const order = [];
  let limited = true;
  const queue = createQueue({
    dir, minGapMs: 0, sleep: noSleep,
    send: async job => {
      if (job.channelId === 'C3' && limited) {
        limited = false;
        const err = new Error('rate limited');
        err.retryAfterMs = 0;
        throw err;
      }
      order.push(job.channelId);
    }
  });
  await queue.enqueue({ channelId: 'C3', action: 'send', payload: 1 });
  await queue.enqueue({ channelId: 'C4', action: 'send', payload: 2 });
  await queue.idle();
  queue.resume();
  await queue.idle();
  assert.ok(order.includes('C3'));
  assert.ok(order.includes('C4'));
});

test('a job that fails permanently is dropped and reported', async () => {
  const dir = tempDir();
  const failed = [];
  const queue = createQueue({
    dir, minGapMs: 0, sleep: noSleep,
    onFailed: (job, err) => failed.push({ channelId: job.channelId, reason: err.message }),
    send: async () => { const e = new Error('Unknown Channel'); e.permanent = true; throw e; }
  });
  await queue.enqueue({ channelId: 'C5', action: 'send', payload: 1 });
  await queue.idle();
  assert.equal(queue.pending(), 0);
  assert.deepEqual(failed, [{ channelId: 'C5', reason: 'Unknown Channel' }]);
});

test('each anonymous ID has its own colour, and the same ID always keeps the same colour', () => {
  const { colorFor } = require('../utils/gan/containers');
  const ids = Array.from({ length: 50 }, (_, i) => `Anonymous-${1000 + i}`);
  const colours = ids.map(colorFor);
  assert.equal(new Set(colours).size, ids.length, 'no two of the first 50 IDs share a colour');
  assert.equal(colorFor('Anonymous-9823'), colorFor('Anonymous-9823'));
  assert.ok(colours.every(c => c >= 0 && c <= 0xFFFFFF));
});

test('the admin post shows the user avatar as a thumbnail on the right of its header', () => {
  const { original } = require('../systems/gan/admin-feed');
  const card = original({ anonId: 'Anonymous-9823', seq: 1, discordId: '123', authorName: 'someone', accountCreated: '2026-01-01', accountAgeDays: 300, joinedAt: '2026-02-01', acceptedAt: '2026-02-02', guildId: 'G', channelId: 'C', at: 'now', unix: 1, text: 'hi', filter: { decision: 'allow', score: 0, reasons: [] }, avatarUrl: 'https://cdn.example/avatar.png' });
  const section = card.components.find(b => b.type === 9);
  assert.ok(section, 'the header is a section');
  assert.equal(section.accessory.type, 11);
  assert.equal(section.accessory.media.url, 'https://cdn.example/avatar.png');
});

test('a reply links to the replied message as it appears in that server, not the original server', async () => {
  const { createIndex, createExecutor } = require('../systems/gan/relay');
  const { createStore } = require('../utils/gan/storage');
  const store = createStore({ dir: tempDir() });
  const index = createIndex(store);
  await index.addCopy(1, 'C2', 'copy-in-server-2');
  await index.addOrigin({ seq: 1, messageId: 'origin-in-server-1', channelId: 'C1', guildId: 'G1', discordId: '111' });
  let captured = null;
  const run = createExecutor({ index, adapter: { sendContainer: async (ch, container) => { captured = JSON.stringify(container); return 'new-id'; } } });
  await run({ action: 'send', channelId: 'C2', payload: { seq: 2, anonId: 'Anonymous-1', text: 'reply', at: '2026-11-18T00:00:00.000Z', replyQuote: 'first', replyToSeq: 1, targetGuildId: 'G2' } });
  assert.match(captured, /https:\/\/discord\.com\/channels\/G2\/C2\/copy-in-server-2/);
  assert.doesNotMatch(captured, /origin-in-server-1/);
  await run({ action: 'send', channelId: 'C1', payload: { seq: 2, anonId: 'Anonymous-1', text: 'reply', at: '2026-11-18T00:00:00.000Z', replyQuote: 'first', replyToSeq: 1, targetGuildId: 'G1' } });
  assert.match(captured, /https:\/\/discord\.com\/channels\/G1\/C1\/origin-in-server-1/);
});
