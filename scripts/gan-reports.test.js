'use strict';
// Stage 5 tests: reports and their live updates. Run with: node --test scripts/gan-reports.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../utils/gan/storage');
const { createReports, resolveTarget } = require('../systems/gan/reports');
const { createIndex } = require('../systems/gan/relay');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gan-reports-'));
const textOf = c => c.components.filter(b => b.type === 10).map(b => b.content).join('\n');

function fakeAdapter() {
  const log = [];
  let n = 0;
  return {
    log,
    postReport: async (ch, container) => { log.push(['postReport', ch, textOf(container)]); return `rep-msg-${++n}`; },
    editReport: async (ch, id, container) => { log.push(['editReport', ch, id, textOf(container)]); },
    postFollowup: async (ch, text) => { log.push(['followup', ch, text]); }
  };
}

const FILING = { reporterDiscordId: '111', reporterAnon: 'Anonymous-11', seq: 5, text: 'original words', reportedDiscordId: '222', reportedAnon: 'Anonymous-22', reason: 'spam' };

test('a report is filed as one container with the reporter, the reported person and the reason', async () => {
  const store = createStore({ dir: tempDir() });
  const adapter = fakeAdapter();
  const reports = createReports({ store, adapter, reportChannelId: 'REPORTS' });
  const id = await reports.file(FILING);
  assert.equal(id, 'R-1');
  const text = adapter.log[0][2];
  assert.match(text, /GAN report R-1/);
  assert.match(text, /Anonymous-22/);
  assert.match(text, /spam/);
  assert.equal(reports.get('R-1').reason, 'spam');
  assert.ok(store.readAll('reports').records.some(r => r.type === 'report-message' && r.reportId === 'R-1'));
});

test('an edit of the reported message updates the same report and posts the new text under it', async () => {
  const store = createStore({ dir: tempDir() });
  const adapter = fakeAdapter();
  const reports = createReports({ store, adapter, reportChannelId: 'REPORTS' });
  await reports.file(FILING);
  await reports.onEdited(5, 'changed words', '2026-11-13T10:00:00Z');
  const edit = adapter.log.find(l => l[0] === 'editReport');
  assert.equal(edit[2], 'rep-msg-1', 'the same report message is edited');
  assert.match(edit[3], /Edits:\*\* 1/);
  assert.ok(adapter.log.some(l => l[0] === 'followup' && /changed words/.test(l[2])), 'the new text is posted');
});

test('a delete of the reported message is shown in the report and noted under it', async () => {
  const store = createStore({ dir: tempDir() });
  const adapter = fakeAdapter();
  const reports = createReports({ store, adapter, reportChannelId: 'REPORTS' });
  await reports.file(FILING);
  await reports.onDeleted(5, '2026-11-13T11:00:00Z');
  const edit = adapter.log.find(l => l[0] === 'editReport');
  assert.match(edit[3], /Deleted at 2026-11-13T11:00:00Z/);
  assert.ok(adapter.log.some(l => l[0] === 'followup' && /was deleted/.test(l[2])));
});

test('reports and their updates survive a restart', async () => {
  const dir = tempDir();
  const first = createReports({ store: createStore({ dir }), adapter: fakeAdapter(), reportChannelId: 'REPORTS' });
  await first.file(FILING);
  await first.onEdited(5, 'v2', '2026-11-13T10:00:00Z');
  const adapter = fakeAdapter();
  const after = createReports({ store: createStore({ dir }), adapter, reportChannelId: 'REPORTS' });
  assert.equal(after.get('R-1').edits.length, 1);
  await after.onEdited(5, 'v3', '2026-11-13T12:00:00Z');
  assert.equal(adapter.log.find(l => l[0] === 'editReport')[2], 'rep-msg-1', 'the saved report message is still found after a restart');
});

test('a report can be found from the original message or from the bot copy', async () => {
  const store = createStore({ dir: tempDir() });
  const index = createIndex(store);
  await store.append('events', { type: 'sent', seq: 9, anonId: 'Anonymous-9', discordId: '333', text: 'hello there' });
  await index.addOrigin({ seq: 9, messageId: 'orig-9', channelId: 'C1', guildId: 'G1', discordId: '333' });
  await index.addCopy(9, 'C2', 'copy-9');
  assert.equal(resolveTarget('orig-9', index, store).text, 'hello there');
  assert.equal(resolveTarget('copy-9', index, store).reportedDiscordId, '333');
  assert.equal(resolveTarget('unknown', index, store), null);
});
