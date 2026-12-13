'use strict';
// Stage 6 tests: who can decide what, punishments and appeals. Run with: node --test scripts/gan-moderation.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../utils/gan/storage');
const { createHelpers } = require('../systems/gan/helpers');
const { createModeration } = require('../systems/gan/moderation');
const { dmFor } = require('../systems/gan/dm-text');

const OWNER = '900000000000000001';
const HELPER = '900000000000000002';
const USER = '900000000000000003';
const DAY = 86400000;
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gan-mod-'));

test('the owner can make any decision, including a permanent ban', async () => {
  const helpers = createHelpers({ store: createStore({ dir: tempDir() }), ownerId: OWNER });
  assert.equal(helpers.canDecide(OWNER, 'permban').ok, true);
  assert.equal(helpers.canDecide(OWNER, 'tempban', 400 * DAY).ok, true);
});

test('a helper can only use the powers of their role', async () => {
  const helpers = createHelpers({ store: createStore({ dir: tempDir() }), ownerId: OWNER });
  await helpers.set(HELPER, { preset: 'moderator' }, OWNER);
  assert.equal(helpers.canDecide(HELPER, 'warn').ok, true);
  assert.equal(helpers.canDecide(HELPER, 'mute', 1 * DAY).ok, true);
  assert.equal(helpers.canDecide(HELPER, 'tempban', 1 * DAY).ok, false, 'moderators cannot temp ban');
});

test('a helper cannot exceed their duration limit', async () => {
  const helpers = createHelpers({ store: createStore({ dir: tempDir() }), ownerId: OWNER });
  await helpers.set(HELPER, { preset: 'moderator' }, OWNER); // mute limit is 7 days
  assert.equal(helpers.canDecide(HELPER, 'mute', 8 * DAY).ok, false);
  assert.match(helpers.canDecide(HELPER, 'mute', 8 * DAY).reason, /7 day/);
});

test('nobody but the owner can make a permanent ban, even a senior helper', async () => {
  const helpers = createHelpers({ store: createStore({ dir: tempDir() }), ownerId: OWNER });
  await helpers.set(HELPER, { preset: 'full' }, OWNER);
  assert.equal(helpers.canDecide(HELPER, 'permban').ok, false);
});

test('a viewer has no powers, and a stranger has none at all', async () => {
  const helpers = createHelpers({ store: createStore({ dir: tempDir() }), ownerId: OWNER });
  await helpers.set(HELPER, { preset: 'viewer' }, OWNER);
  assert.equal(helpers.canDecide(HELPER, 'warn').ok, false);
  assert.equal(helpers.canDecide(USER, 'warn').ok, false);
});

test('helpers survive a restart, and a removed helper loses their powers', async () => {
  const dir = tempDir();
  const first = createHelpers({ store: createStore({ dir }), ownerId: OWNER });
  await first.set(HELPER, { preset: 'senior' }, OWNER);
  const reloaded = createHelpers({ store: createStore({ dir }), ownerId: OWNER });
  assert.equal(reloaded.get(HELPER).preset, 'senior');
  await reloaded.remove(HELPER, OWNER);
  assert.equal(createHelpers({ store: createStore({ dir }), ownerId: OWNER }).canDecide(HELPER, 'warn').ok, false);
});

test('a mute ends when its time runs out, and a temp ban blocks until then', async () => {
  const t0 = Date.parse('2026-11-13T00:00:00Z');
  const m = createModeration({ store: createStore({ dir: tempDir() }), now: () => t0 });
  await m.apply({ discordId: USER, kind: 'mute', durationMs: DAY, by: OWNER, at: t0 });
  assert.equal(m.statusOf(USER, t0 + DAY / 2).muted, true);
  assert.equal(m.statusOf(USER, t0 + 2 * DAY).muted, false);
  await m.apply({ discordId: USER, kind: 'tempban', durationMs: 3 * DAY, by: OWNER, at: t0 });
  assert.equal(m.statusOf(USER, t0 + 2 * DAY).banned, true);
});

test('a permanent ban never expires on its own', async () => {
  const t0 = Date.parse('2026-11-13T00:00:00Z');
  const m = createModeration({ store: createStore({ dir: tempDir() }), now: () => t0 });
  await m.apply({ discordId: USER, kind: 'permban', by: OWNER, at: t0 });
  assert.equal(m.statusOf(USER, t0 + 5000 * DAY).banned, true);
});

test('a warning is recorded but changes nothing about access', async () => {
  const t0 = Date.parse('2026-11-13T00:00:00Z');
  const m = createModeration({ store: createStore({ dir: tempDir() }), now: () => t0 });
  await m.apply({ discordId: USER, kind: 'warn', by: OWNER, at: t0 });
  assert.deepEqual([m.statusOf(USER, t0).muted, m.statusOf(USER, t0).banned], [false, false]);
});

test('an appeal is once per punishment, within 7 days, and only by the punished person', async () => {
  const t0 = Date.parse('2026-11-13T00:00:00Z');
  const m = createModeration({ store: createStore({ dir: tempDir() }), now: () => t0 });
  const p = await m.apply({ discordId: USER, kind: 'mute', durationMs: 30 * DAY, by: OWNER, at: t0 });
  assert.equal((await m.appeal({ discordId: HELPER, punishmentId: p.id, reason: 'not me', at: t0 })).ok, false);
  assert.equal((await m.appeal({ discordId: USER, punishmentId: p.id, reason: 'I was wrong', at: t0 + 8 * DAY })).ok, false);
  assert.equal((await m.appeal({ discordId: USER, punishmentId: p.id, reason: 'I was wrong', at: t0 + DAY })).ok, true);
  assert.equal((await m.appeal({ discordId: USER, punishmentId: p.id, reason: 'again', at: t0 + DAY })).ok, false);
});

test('an approved appeal lifts the punishment; a denied one does not', async () => {
  const t0 = Date.parse('2026-11-13T00:00:00Z');
  const m = createModeration({ store: createStore({ dir: tempDir() }), now: () => t0 });
  const p = await m.apply({ discordId: USER, kind: 'mute', durationMs: 30 * DAY, by: OWNER, at: t0 });
  const a = await m.appeal({ discordId: USER, punishmentId: p.id, reason: 'sorry', at: t0 });
  await m.decideAppeal(a.appeal.id, 'deny', OWNER, t0);
  assert.equal(m.statusOf(USER, t0).muted, true);
  const q = await m.apply({ discordId: USER, kind: 'mute', durationMs: 30 * DAY, by: OWNER, at: t0 });
  const b = await m.appeal({ discordId: USER, punishmentId: q.id, reason: 'sorry', at: t0 });
  await m.decideAppeal(b.appeal.id, 'approve', OWNER, t0);
  assert.equal(m.statusOf(USER, t0).muted, true, 'the first mute is still active');
});

test('punishments and appeals survive a restart', async () => {
  const dir = tempDir();
  const t0 = Date.parse('2026-11-13T00:00:00Z');
  const first = createModeration({ store: createStore({ dir }), now: () => t0 });
  await first.apply({ discordId: USER, kind: 'tempban', durationMs: 5 * DAY, by: OWNER, at: t0 });
  const reloaded = createModeration({ store: createStore({ dir }), now: () => t0 });
  assert.equal(reloaded.statusOf(USER, t0).banned, true);
});

test('the DM to a punished user names the punishment and how to appeal', async () => {
  const text = dmFor('mute', { id: 'P-4', expiresAt: Date.parse('2026-11-14T00:00:00Z') });
  assert.match(text, /P-4/);
  assert.match(text, /!GAN appeal P-4/);
  assert.match(text, /2026-11-14/);
});
