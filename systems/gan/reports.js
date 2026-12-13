'use strict';
// Reports and review posts. Each one is a record with decision buttons, posted in the report channel,
// or in the review channel for flagged messages. Later edits and deletes update the same post,
// and each change is posted under it. Everything is saved and kept forever.
const { reportContainer } = require('../../utils/gan/containers');

const DECISIONS = [
  { id: 'warn', label: 'Warn', style: 2 },
  { id: 'mute', label: 'Mute', style: 1 },
  { id: 'tempban', label: 'Temp ban', style: 4 },
  { id: 'permban', label: 'Perm ban', style: 4 },
  { id: 'dismiss', label: 'Dismiss', style: 2 }
];

function decisionRows(reportId) {
  return [{
    type: 1,
    components: DECISIONS.map(d => ({ type: 2, style: d.style, label: d.label, custom_id: `gan:report:${reportId}:${d.id}` }))
  }];
}

function createReports({ store, adapter, reportChannelId, reviewChannelId = reportChannelId, now = () => new Date().toISOString() }) {
  const reports = new Map();  // report ID -> record
  const messages = new Map(); // report ID -> message ID of its post
  const channels = new Map(); // report ID -> channel ID of its post
  let counter = 0;

  for (const r of store.readAll('reports').records) {
    if (r.type === 'report') {
      reports.set(r.id, { ...r, edits: [], deletedAt: null });
      counter = Math.max(counter, parseInt(r.id.slice(2), 10));
    }
    if (r.type === 'report-message') {
      messages.set(r.reportId, r.messageId);
      channels.set(r.reportId, r.channelId || reportChannelId);
    }
    if (r.type === 'report-update') {
      const rep = reports.get(r.reportId);
      if (!rep) continue;
      if (r.kind === 'edit') rep.edits.push({ at: r.at, text: r.text });
      if (r.kind === 'delete') rep.deletedAt = r.at;
    }
    if (r.type === 'report-decision' && reports.has(r.reportId)) reports.get(r.reportId).decision = r.text;
  }

  const channelOf = id => channels.get(id) || reportChannelId;
  const containerFor = rep => reportContainer(rep, rep.decision ? [] : decisionRows(rep.id));

  async function file(input, channelId = reportChannelId) {
    counter += 1;
    const id = `R-${counter}`;
    const rep = { type: 'report', id, edits: [], deletedAt: null, decision: null, at: now(), ...input };
    await store.append('reports', rep);
    reports.set(id, rep);
    const messageId = await adapter.postReport(channelId, containerFor(rep));
    messages.set(id, messageId);
    channels.set(id, channelId);
    await store.append('reports', { type: 'report-message', reportId: id, messageId, channelId });
    return id;
  }

  // A flagged message: a review post with the same decision buttons as a report.
  function fileReview({ seq, anonId, discordId, text, analysis, at, inviteUrl = null }) {
    const reasons = analysis.reasons.map(r => r.label).join('; ') || 'none';
    return file({
      reporterDiscordId: 'filter',
      reporterAnon: 'Filter',
      seq, text,
      reportedDiscordId: discordId,
      reportedAnon: anonId,
      reason: `Flagged by the filter, score ${analysis.score}. Rules: ${reasons}`,
      inviteUrl,
      at: at || now()
    }, reviewChannelId);
  }

  // The reported message was edited: the post is updated, and the new text is posted under it.
  async function onEdited(seq, text, at = now()) {
    for (const rep of reports.values()) {
      if (rep.seq !== seq) continue;
      rep.edits.push({ at, text });
      await store.append('reports', { type: 'report-update', reportId: rep.id, kind: 'edit', text, at });
      await adapter.editReport(channelOf(rep.id), messages.get(rep.id), containerFor(rep)).catch(() => {});
      await adapter.postFollowup(channelOf(rep.id), `${rep.id}: edit ${rep.edits.length} at ${at} (UTC)\\n> ${text.slice(0, 1800)}`).catch(() => {});
    }
  }

  // The reported message was deleted: the post shows the time, and a note is posted under it.
  async function onDeleted(seq, at = now()) {
    for (const rep of reports.values()) {
      if (rep.seq !== seq || rep.deletedAt) continue;
      rep.deletedAt = at;
      await store.append('reports', { type: 'report-update', reportId: rep.id, kind: 'delete', at });
      await adapter.editReport(channelOf(rep.id), messages.get(rep.id), containerFor(rep)).catch(() => {});
      await adapter.postFollowup(channelOf(rep.id), `${rep.id}: the reported message was deleted at ${at} (UTC)`).catch(() => {});
    }
  }

  // Records the decision and updates the post. A report is decided once.
  async function decide(reportId, text, by, at = now()) {
    const rep = reports.get(reportId);
    if (!rep) return false;
    rep.decision = text;
    await store.append('reports', { type: 'report-decision', reportId, text, by, at });
    await adapter.editReport(channelOf(reportId), messages.get(reportId), containerFor(rep)).catch(() => {});
    return true;
  }

  return {
    file,
    fileReview,
    onEdited,
    onDeleted,
    decide,
    messageIdFor: id => messages.get(id) || null,
    get: id => reports.get(id) || null,
    list: () => [...reports.values()]
  };
}

// Works out which GAN message a Discord message is: the original in the user's server, or a copy posted by the bot.
function resolveTarget(messageId, index, store) {
  const origin = index.originOf(messageId);
  const seq = origin ? origin.seq : index.seqOfCopy(messageId);
  if (seq == null) return null;
  const sent = store.readAll('events').records.filter(e => e.type === 'sent' && e.seq === seq).pop();
  if (!sent) return null;
  return { seq, text: sent.text, reportedDiscordId: sent.discordId, reportedAnon: sent.anonId, guildId: sent.guildId, channelId: sent.channelId };
}

module.exports = { createReports, resolveTarget, decisionRows, DECISIONS };
