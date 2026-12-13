'use strict';
// Stage 3 tests (part 2): the pipeline and the job runner, with fake Discord actions.
// Run with: node --test scripts/gan-pipeline.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../utils/gan/storage');
const { createIdentities } = require('../utils/gan/identity');
const { createPipeline } = require('../systems/gan/pipeline');
const { createAcceptance } = require('../systems/gan/acceptance');
const { createIndex, createExecutor } = require('../systems/gan/relay');
const { createRateLimiter } = require('../utils/gan/rate-limit');

// The rate limit has its own tests, so the pipeline tests run without it.
const NO_LIMIT = createRateLimiter([]);

const OLD = Date.now() - 200 * 86400000; // an account 200 days old
const NEW = Date.now() - 2 * 86400000;   // an account 2 days old
const SERVERS = { G1: 'C1', G2: 'C2', G3: 'C3' };
const ADMIN = 'ADMIN';

function setup(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gan-pipe-'));
  const store = createStore({ dir });
  const calls = { dm: [], deleted: [], review: [], registration: [], accept: [] };
  const jobs = [];
  const adapter = {
    temporary: async (channelId, text) => { calls.dm.push([channelId, text]); },
    deleteMessage: async (channelId, messageId) => { calls.deleted.push([channelId, messageId]); },
    dm: async (discordId, text) => { calls.dm.push([discordId, text]); },
    sendReview: async (seq, anonId, text, analysis) => { calls.review.push({ seq, decision: analysis.decision }); },
    notifyRegistration: async info => { calls.registration.push(info); },
    askAcceptance: async (discordId, info) => { calls.accept.push([discordId, info]); }
  };
  const servers = { getServers: () => SERVERS, getChannel: g => SERVERS[g] || null };
  const index = createIndex(store);
  const pipeline = createPipeline({ limiter: NO_LIMIT, 
    store,
    identities: createIdentities(store),
    acceptance: createAcceptance(store),
    queue: { enqueue: async job => { jobs.push(job); return jobs.length; } },
    servers,
    adapter,
    status: () => ({ banned: false, muted: false }),
    index,
    adminChannelId: ADMIN,
    hooks: { onFlagged: f => calls.review.push({ seq: f.seq, decision: f.analysis.decision }) },
    ...overrides
  });
  return { pipeline, calls, jobs, store, index };
}

const msg = (over = {}) => ({
  guildId: 'G1', channelId: 'C1', messageId: 'm1', discordId: '111111111111111111',
  accountCreatedMs: OLD, content: 'good morning everyone', replyToMessageId: null, ...over
});

// Sends a first message and accepts it, so later messages are not held.
async function acceptFirst(s, discordId = '111111111111111111', messageId = 'first') {
  await s.pipeline.onMessage(msg({ discordId, messageId }));
  return s.pipeline.onAccept(discordId, messageId);
}

test('a brand-new account is refused and its message is removed', async () => {
  const s = setup();
  const r = await s.pipeline.onMessage(msg({ accountCreatedMs: NEW }));
  assert.equal(r.reason, 'account-too-new');
  assert.deepEqual(s.calls.deleted, [['C1', 'm1']]);
  assert.match(s.calls.dm[0][1], /3 months/);
  assert.equal(s.jobs.filter(j => j.action !== 'admin-note').length, 0);
});

test('a first message stays in its channel and is held until the user accepts', async () => {
  const s = setup();
  const held = await s.pipeline.onMessage(msg());
  assert.equal(held.status, 'held');
  assert.equal(s.calls.deleted.length, 0, 'the message is not deleted');
  assert.equal(s.calls.accept.length, 1, 'the user is asked to accept');
  assert.equal(s.jobs.filter(j => j.action !== 'admin-note').length, 0, 'nothing is relayed before acceptance');
  const sent = await s.pipeline.onAccept('111111111111111111', 'm1');
  assert.equal(sent.status, 'sent');
  const sends = s.jobs.filter(j => j.action === 'send').map(j => j.channelId).sort();
  assert.deepEqual(sends, ['C2', 'C3'], 'other servers get it, the origin server keeps the original');
});

test('Reject means the held message is never relayed', async () => {
  const s = setup();
  await s.pipeline.onMessage(msg());
  const r = await s.pipeline.onReject('111111111111111111', 'm1');
  assert.equal(r.status, 'rejected-by-user');
  const again = await s.pipeline.onAccept('111111111111111111', 'm1');
  assert.equal(again.status, 'nothing-held', 'a rejected message cannot be accepted later');
  assert.equal(s.jobs.filter(j => j.action !== 'admin-note').length, 0);
});

test('a held first message survives a restart and can still be accepted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gan-held-'));
  const store = createStore({ dir });
  const first = createPipeline({ limiter: NO_LIMIT,  store, identities: createIdentities(store), acceptance: createAcceptance(store), queue: { enqueue: async () => 1 }, servers: { getServers: () => SERVERS, getChannel: g => SERVERS[g] || null }, adapter: { deleteMessage: async () => {}, dm: async () => {}, askAcceptance: async () => {}, sendReview: async () => {} }, status: () => ({ banned: false, muted: false }), index: createIndex(store), adminChannelId: ADMIN });
  await first.onMessage(msg());
  const jobs = [];
  const after = createPipeline({ limiter: NO_LIMIT,  store: createStore({ dir }), identities: createIdentities(createStore({ dir })), acceptance: createAcceptance(createStore({ dir })), queue: { enqueue: async j => jobs.push(j) }, servers: { getServers: () => SERVERS, getChannel: g => SERVERS[g] || null }, adapter: { deleteMessage: async () => {}, dm: async () => {}, askAcceptance: async () => {}, sendReview: async () => {} }, status: () => ({ banned: false, muted: false }), index: createIndex(createStore({ dir })), adminChannelId: ADMIN });
  const r = await after.onAccept('111111111111111111', 'm1');
  assert.equal(r.status, 'sent');
  assert.ok(jobs.some(j => j.action === 'send'));
});

test('an edit made before accepting is the version that gets sent', async () => {
  const s = setup();
  await s.pipeline.onMessage(msg({ content: 'first try' }));
  const e = await s.pipeline.onEdit(msg({ content: 'better text' }));
  assert.equal(e.status, 'held-edit-saved');
  s.jobs.length = 0;
  await s.pipeline.onAccept('111111111111111111', 'm1');
  const send = s.jobs.find(j => j.action === 'send');
  assert.equal(send.payload.text, 'better text');
});

test('a message that breaks a rule is refused before it can be held for acceptance', async () => {
  const s = setup();
  const r = await s.pipeline.onMessage(msg({ content: 'add me on insta john' }));
  assert.equal(r.reason, 'blocked');
  assert.equal(s.calls.accept.length, 0);
});

test('an accepted message goes to the other GAN servers and the admin feed, not the origin copy', async () => {
  const s = setup();
  await acceptFirst(s);
  s.jobs.length = 0;
  const r = await s.pipeline.onMessage(msg({ messageId: 'm2', content: 'hello' }));
  assert.equal(r.status, 'sent');
  const sends = s.jobs.filter(j => j.action === 'send').map(j => j.channelId).sort();
  assert.deepEqual(sends, ['C2', 'C3']);
  assert.ok(s.jobs.some(j => j.action === 'admin-send' && j.channelId === ADMIN && j.payload.discordId === '111111111111111111'));
  assert.equal(s.store.readAll('index').records.some(x => x.type === 'origin' && x.messageId === 'm2'), true);
});

test('a blocked message stays in its channel, is not relayed, and the user is told which rule they broke', async () => {
  const s = setup();
  await acceptFirst(s);
  s.jobs.length = 0;
  const r = await s.pipeline.onMessage(msg({ messageId: 'm3', content: 'add me on insta john' }));
  assert.equal(r.status, 'rejected');
  assert.equal(r.reason, 'blocked');
  assert.equal(s.jobs.filter(j => j.action !== 'admin-note').length, 0);
  assert.equal(s.calls.deleted.some(([, id]) => id === 'm3'), false, 'the message stays in its channel');
  assert.ok(s.calls.dm.some(([, text]) => /broke these rules/.test(text)));
  assert.ok(s.store.readAll('events').records.some(e => e.type === 'rejected' && e.text === 'add me on insta john'));
});

test('a flagged message is sent and copied to the review channel', async () => {
  const s = setup();
  await acceptFirst(s);
  s.jobs.length = 0;
  const r = await s.pipeline.onMessage(msg({ messageId: 'm4', content: 'dm me' }));
  assert.equal(r.status, 'sent');
  assert.equal(s.calls.review.length, 1);
  assert.equal(s.calls.review[0].decision, 'flag');
  assert.ok(s.jobs.length > 0);
});

test('a banned or muted user is refused', async () => {
  const banned = setup({ status: () => ({ banned: true, muted: false }) });
  assert.equal((await banned.pipeline.onMessage(msg())).reason, 'banned');
  const muted = setup({ status: () => ({ banned: false, muted: true }) });
  assert.equal((await muted.pipeline.onMessage(msg())).reason, 'muted');
});

test('a reply carries a quote of the message it answers', async () => {
  const s = setup();
  await acceptFirst(s);
  // Pretend a copy of message number 1 was posted in channel C2 with ID "copy-1".
  await s.pipeline.onMessage(msg({ messageId: 'm5', content: 'the original text' }));
  const originSeq = s.store.readAll('events').records.filter(e => e.type === 'sent').pop().seq;
  s.jobs.length = 0;
  await s.store.append('index', { type: 'copy', seq: originSeq, channelId: 'C2', messageId: 'copy-1' });
  const idx = createIndex(s.store);
  const pipeline = createPipeline({ limiter: NO_LIMIT,  store: s.store, identities: createIdentities(s.store), acceptance: createAcceptance(s.store), queue: { enqueue: async j => s.jobs.push(j) }, servers: { getServers: () => SERVERS, getChannel: g => SERVERS[g] || null }, adapter: { deleteMessage: async () => {}, dm: async () => {}, sendReview: async () => {} }, status: () => ({ banned: false, muted: false }), index: idx, adminChannelId: ADMIN });
  await pipeline.onMessage(msg({ messageId: 'm6', content: 'replying', replyToMessageId: 'copy-1' }));
  const send = s.jobs.find(j => j.action === 'send');
  assert.equal(send.payload.replyQuote, 'the original text');
});

test('an edit that passes is sent to the other servers as an edit', async () => {
  const s = setup();
  await acceptFirst(s);
  await s.pipeline.onMessage(msg({ messageId: 'm7', content: 'first draft' }));
  s.jobs.length = 0;
  const r = await s.pipeline.onEdit(msg({ messageId: 'm7', content: 'second draft' }));
  assert.equal(r.status, 'edited');
  assert.deepEqual(s.jobs.filter(j => j.action === 'edit').map(j => j.channelId).sort(), ['C2', 'C3']);
  assert.ok(s.store.readAll('events').records.some(e => e.type === 'edited' && e.text === 'second draft'));
});

test('an edit that breaks a rule is removed and the user is told', async () => {
  const s = setup();
  await acceptFirst(s);
  await s.pipeline.onMessage(msg({ messageId: 'm8', content: 'hello' }));
  s.jobs.length = 0;
  const r = await s.pipeline.onEdit(msg({ messageId: 'm8', content: 'add me on insta john' }));
  assert.equal(r.status, 'edit-rejected');
  assert.equal(s.jobs.filter(j => j.action !== 'admin-note').length, 0);
  assert.equal(s.calls.deleted.some(([, id]) => id === 'm8'), false, 'a blocked edit stays in its channel');
});

test('a delete in the origin server removes every copy', async () => {
  const s = setup();
  await acceptFirst(s);
  await s.pipeline.onMessage(msg({ messageId: 'm9', content: 'bye soon' }));
  s.jobs.length = 0;
  const r = await s.pipeline.onDelete('m9', 'C1');
  assert.equal(r.status, 'deleted');
  assert.deepEqual(s.jobs.filter(j => j.action === 'delete').map(j => j.channelId).sort(), ['C2', 'C3']);
  assert.ok(s.jobs.some(j => j.action === 'admin-note' && /deleted/.test(j.payload.title)));
});

test('the job runner posts, edits and deletes copies, and waits when a copy is not posted yet', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gan-exec-'));
  const store = createStore({ dir });
  const index = createIndex(store);
  const posted = [];
  const adapter = {
    sendContainer: async (ch, container) => { posted.push(['send', ch, JSON.stringify(container)]); return `copy-${ch}`; },
    editContainer: async (ch, id, container) => { posted.push(['edit', ch, id, JSON.stringify(container)]); },
    deleteMessage: async (ch, id) => { posted.push(['delete', ch, id]); }
  };
  const run = createExecutor({ index, adapter });
  await run({ action: 'send', channelId: 'C2', payload: { seq: 1, anonId: 'Anonymous-5', text: 'hi', at: 'x', color: 1 } });
  await run({ action: 'edit', channelId: 'C2', payload: { seq: 1, anonId: 'Anonymous-5', text: 'hi there', at: 'x', color: 1 } });
  await run({ action: 'delete', channelId: 'C2', payload: { seq: 1 } });
  assert.deepEqual(posted.map(p => p[0]), ['send', 'edit', 'delete']);
  assert.equal(posted[1][2], 'copy-C2');
  assert.match(posted[1][3], /hi there/);
  await assert.rejects(run({ action: 'edit', channelId: 'C9', payload: { seq: 4, anonId: 'x', text: 'y', at: 'x', color: 1 } }), err => err.retryAfterMs === 2000);
});

test('a reply carries a quote in every case: another server, the same server, and the same channel', async () => {
  const s = setup();
  const A = '111111111111111111';
  const B = '222222222222222222';
  await acceptFirst(s, A);
  await acceptFirst(s, B, 'first-b');
  // A writes the message in the origin server G1. Its copies are posted in G2 and G3.
  await s.pipeline.onMessage(msg({ discordId: A, messageId: 'origin-1', content: 'first thing' }));
  const originSeq = s.index.originOf('origin-1').seq;
  await s.index.addCopy(originSeq, 'C2', 'copy-2');
  await s.index.addCopy(originSeq, 'C3', 'copy-3');
  s.jobs.length = 0;
  const cases = [
    { name: 'another server', guildId: 'G2', channelId: 'C2', replyToMessageId: 'copy-2', messageId: 'r-other' },
    { name: 'the same server', guildId: 'G3', channelId: 'C3', replyToMessageId: 'copy-3', messageId: 'r-same-server' },
    { name: 'the same channel', guildId: 'G1', channelId: 'C1', replyToMessageId: 'origin-1', messageId: 'r-same-channel' }
  ];
  for (const c of cases) {
    s.jobs.length = 0;
    const r = await s.pipeline.onMessage(msg({ discordId: B, content: `reply from ${c.name}`, ...c }));
    assert.equal(r.status, 'sent', c.name);
    const send = s.jobs.find(j => j.action === 'send' || j.action === 'admin-send');
    assert.ok(send, `${c.name}: a copy is relayed`);
    assert.equal(send.payload.replyQuote, 'first thing', `${c.name}: the quote shows the replied text`);
  }
});

test('a message in a thread under the GAN channel is treated as part of that channel', async () => {
  const s = setup();
  await acceptFirst(s, '111111111111111111');
  s.jobs.length = 0;
  const r = await s.pipeline.onMessage(msg({ discordId: '111111111111111111', messageId: 'thread-msg', channelId: 'THREAD-1', gateChannelId: 'C1', content: 'from a thread' }));
  assert.equal(r.status, 'sent');
  assert.ok(s.jobs.some(j => j.action === 'send' && j.channelId === 'C2'));
});

test('a follow-up from the same person within 30 seconds is compact, and another person starts a full post', async () => {
  const s = setup();
  const A = '111111111111111111';
  const B = '222222222222222222';
  await acceptFirst(s, A);
  await acceptFirst(s, B, 'first-b');
  s.jobs.length = 0;
  await s.pipeline.onMessage(msg({ discordId: A, messageId: 'c1', content: 'one' }));
  await s.pipeline.onMessage(msg({ discordId: A, messageId: 'c2', content: 'two' }));
  await s.pipeline.onMessage(msg({ discordId: B, messageId: 'c3', content: 'three' }));
  const sends = s.jobs.filter(j => j.action === 'send' && j.channelId === 'C2').map(j => j.payload.compact);
  assert.deepEqual(sends, [false, true, false]);
});
