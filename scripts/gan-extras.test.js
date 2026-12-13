'use strict';
// Stage 7 and 8 tests: mutual blocks, history, the searching animation, the disk check, and blocked replies. Run with: node --test scripts/gan-extras.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../utils/gan/storage');
const { createBlocks } = require('../systems/gan/blocks');
const { checkDisk } = require('../utils/gan/disk');
const { recentFor, withSearchAnimation, historyText, FRAMES } = require('../systems/gan/history');
const { createPipeline } = require('../systems/gan/pipeline');
const { createIdentities } = require('../utils/gan/identity');
const { createAcceptance } = require('../systems/gan/acceptance');
const { createIndex } = require('../systems/gan/relay');
const { createRateLimiter } = require('../utils/gan/rate-limit');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gan-extra-'));
const A = '400000000000000001';
const B = '400000000000000002';

test('a block works both ways, can be undone, and survives a restart', async () => {
  const dir = tempDir();
  const blocks = createBlocks(createStore({ dir }));
  await blocks.block(A, B);
  assert.equal(blocks.between(A, B), true);
  assert.equal(blocks.between(B, A), true, 'the block is mutual');
  assert.equal(createBlocks(createStore({ dir })).between(A, B), true, 'it survives a restart');
  await blocks.unblock(A, B);
  assert.equal(blocks.between(A, B), false);
});

test('a reply between two blocked accounts is not relayed', async () => {
  const dir = tempDir();
  const store = createStore({ dir });
  const index = createIndex(store);
  const blocks = createBlocks(store);
  await blocks.block(A, B);
  // Both accounts have accepted the rules before the pipeline starts.
  await store.append('identities', { type: 'accepted', discordId: A });
  await store.append('identities', { type: 'accepted', discordId: B });
  const jobs = [];
  const sent = [];
  const pipeline = createPipeline({
    store, identities: createIdentities(store), acceptance: createAcceptance(store), index, blocks,
    queue: { enqueue: async j => jobs.push(j) },
    servers: { getServers: () => ({ G1: 'C1', G2: 'C2' }), getChannel: g => ({ G1: 'C1', G2: 'C2' })[g] || null },
    adapter: { deleteMessage: async () => {}, dm: async (id, t) => sent.push(t), temporary: async (ch, t) => sent.push(t), askAcceptance: async () => {}, sendReview: async () => {} },
    status: () => ({ banned: false, muted: false }),
    limiter: createRateLimiter([]),
    analyzeText: () => ({ decision: 'allow', score: 0, reasons: [] })
  });
  const old = Date.now() - 200 * 86400000;
  await pipeline.onMessage({ guildId: 'G1', channelId: 'C1', messageId: 'b1', discordId: B, accountCreatedMs: old, content: 'hi from B', replyToMessageId: null, hasBlockedMedia: false });
  await index.addCopy(1, 'C2', 'copy-b1');
  jobs.length = 0;
  const r = await pipeline.onMessage({ guildId: 'G1', channelId: 'C1', messageId: 'a1', discordId: A, accountCreatedMs: old, content: 'a reply', replyToMessageId: 'copy-b1', hasBlockedMedia: false });
  assert.equal(r.reason, 'blocked-pair');
  assert.equal(jobs.length, 0, 'the reply is not relayed');
  assert.ok(sent.some(t => /blocked the other/.test(t)));
});

test('history lists only the user\'s own sent messages, newest first', async () => {
  const store = createStore({ dir: tempDir() });
  await store.append('events', { type: 'sent', seq: 1, discordId: A, text: 'first', at: 'a' });
  await store.append('events', { type: 'sent', seq: 2, discordId: B, text: 'not mine', at: 'b' });
  await store.append('events', { type: 'sent', seq: 3, discordId: A, text: 'second', at: 'c' });
  const mine = recentFor(store, A);
  assert.deepEqual(mine.map(m => m.text), ['second', 'first']);
  assert.match(historyText(mine), /#3/);
  assert.equal(historyText([]), 'You have no GAN messages yet.');
});

test('the searching animation shows frames until the work is done', async () => {
  const frames = [];
  const result = await withSearchAnimation(
    async text => { frames.push(text); },
    () => new Promise(resolve => setTimeout(() => resolve('done'), 30)),
    { delayMs: 5, sleep: ms => new Promise(r => setTimeout(r, ms)) }
  );
  assert.equal(result, 'done');
  assert.ok(frames.length >= 1);
  assert.ok(frames.every(f => FRAMES.includes(f)));
});

test('the disk check warns at 70% and not below', () => {
  const statfs = used => () => ({ blocks: 1000, bavail: 1000 - used, bsize: 1 });
  assert.equal(checkDisk('/x', { statfs: statfs(690) }).warn, false);
  assert.equal(checkDisk('/x', { statfs: statfs(700) }).warn, true);
  assert.equal(checkDisk('/x', { statfs: statfs(700) }).usedPercent, 70);
});
