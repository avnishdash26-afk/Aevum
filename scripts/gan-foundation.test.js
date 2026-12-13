'use strict';
// Stage 1 tests. They run without Discord.
// Run with: node --test scripts/gan-foundation.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateAnonId, isValidAnonId } = require('../utils/gan/anon-id');
const { parseDuration, durationOrDefault } = require('../utils/gan/duration');
const { createStore, writeJsonAtomic, readJson } = require('../utils/gan/storage');
const { createIdentities, accountOldEnough } = require('../utils/gan/identity');
const { loadEnvChannels, createServerConfig } = require('../utils/gan/config');
const { createAudit } = require('../utils/gan/audit');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gan-test-'));

test('anonymous IDs are unique, never start with zero and match the format', () => {
  const taken = new Set();
  for (let i = 0; i < 2000; i++) {
    const id = generateAnonId(x => taken.has(x));
    assert.ok(isValidAnonId(id), id);
    assert.ok(!taken.has(id));
    taken.add(id);
  }
  assert.equal(isValidAnonId('Anonymous-009823'), false);
  assert.equal(isValidAnonId('Anonymous-0'), false);
  assert.equal(isValidAnonId('Anonymous-1000000'), false);
  assert.equal(isValidAnonId('Anonymous-9823'), true);
});

test('durations parse every unit and the default is one month', () => {
  assert.equal(parseDuration('1s'), 1000);
  assert.equal(parseDuration('30m'), 30 * 60000);
  assert.equal(parseDuration('2h'), 2 * 3600000);
  assert.equal(parseDuration('1d'), 86400000);
  assert.equal(parseDuration('1w'), 604800000);
  assert.equal(parseDuration('1mo'), 2592000000);
  assert.equal(parseDuration('1y'), 31536000000);
  assert.equal(durationOrDefault(undefined), 2592000000);
  assert.equal(parseDuration('0d'), null);
  assert.equal(parseDuration('1x'), null);
  assert.equal(parseDuration('abc'), null);
});

test('records roll over to a new file when the size limit is reached and keep their order', async () => {
  const store = createStore({ dir: tempDir(), maxBytes: 200 });
  for (let i = 0; i < 30; i++) await store.append('events', { n: i, text: 'x'.repeat(20) });
  const dirFiles = fs.readdirSync(store.dir).filter(f => f.startsWith('events-'));
  assert.ok(dirFiles.length > 1, 'expected more than one file');
  const { records, skipped } = store.readAll('events');
  assert.equal(skipped, 0);
  assert.deepEqual(records.map(r => r.n), Array.from({ length: 30 }, (_, i) => i));
});

test('a line cut short by a crash is skipped, and the rest is still read', async () => {
  const dir = tempDir();
  const store = createStore({ dir });
  await store.append('reports', { id: 1 });
  await store.append('reports', { id: 2 });
  fs.appendFileSync(path.join(dir, 'reports-0001.jsonl'), '{"id":3,"tex');
  const { records, skipped } = store.readAll('reports');
  assert.deepEqual(records.map(r => r.id), [1, 2]);
  assert.equal(skipped, 1);
});

test('settings files are written safely and no temporary file is left behind', async () => {
  const dir = tempDir();
  const file = path.join(dir, 'helpers.json');
  await writeJsonAtomic(file, { a: 1 });
  await writeJsonAtomic(file, { a: 2 });
  assert.deepEqual(readJson(file, null), { a: 2 });
  assert.equal(fs.existsSync(`${file}.tmp`), false);
  assert.deepEqual(readJson(path.join(dir, 'missing.json'), { fallback: true }), { fallback: true });
});

test('registration gives one stable ID per account, and IDs are unique across accounts', async () => {
  const store = createStore({ dir: tempDir() });
  const ids = createIdentities(store);
  const first = await ids.register('111111111111111111');
  const again = await ids.register('111111111111111111');
  assert.equal(first.anonId, again.anonId);
  assert.equal(first.isNew, true);
  assert.equal(again.isNew, false);
  assert.equal(store.readAll('identities').records.length, 1);

  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const r = await ids.register(`20000000000000${String(i).padStart(4, '0')}`);
    assert.ok(!seen.has(r.anonId));
    seen.add(r.anonId);
  }
  assert.equal(ids.count(), 301);
});

test('registrations are remembered after a restart', async () => {
  const dir = tempDir();
  const first = await createIdentities(createStore({ dir })).register('333333333333333333');
  const reloaded = createIdentities(createStore({ dir }));
  assert.equal(reloaded.anonFor('333333333333333333'), first.anonId);
  assert.equal(reloaded.discordFor(first.anonId), '333333333333333333');
});

test('an account must be at least three months old to join', () => {
  const now = Date.parse('2026-11-13T00:00:00Z');
  const day = 86400000;
  assert.equal(accountOldEnough(now - 89 * day, now), false);
  assert.equal(accountOldEnough(now - 91 * day, now), true);
});

test('channel settings from .env are checked', () => {
  const bad = loadEnvChannels({});
  assert.equal(bad.ok, false);
  assert.equal(bad.problems.length, 4);
  const good = loadEnvChannels({
    GAN_REPORT_CHANNEL_ID: '123456789012345678',
    GAN_REGISTRATION_CHANNEL_ID: '123456789012345679',
    GAN_REVIEW_CHANNEL_ID: '123456789012345680',
    GAN_ADMIN_CHANNEL_ID: '123456789012345681'
  });
  assert.equal(good.ok, true);
  assert.equal(good.channels.admin, '123456789012345681');
});

test('the GAN channel of each server is saved and removed', async () => {
  const dir = tempDir();
  const servers = createServerConfig(dir);
  await servers.setServerChannel('999999999999999999', '888888888888888888');
  assert.equal(servers.getChannel('999999999999999999'), '888888888888888888');
  await servers.removeServer('999999999999999999');
  assert.equal(servers.getChannel('999999999999999999'), null);
});

test('audit entries are kept in order with a timestamp', async () => {
  const store = createStore({ dir: tempDir() });
  const audit = createAudit(store);
  await audit.record({ actor: 'owner', action: 'warn' });
  await audit.record({ actor: 'helper', action: 'mute' });
  const { records } = audit.list();
  assert.deepEqual(records.map(r => r.action), ['warn', 'mute']);
  assert.ok(records[0].at);
});
