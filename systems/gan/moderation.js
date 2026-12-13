'use strict';
// Punishments: warnings, mutes, temporary bans and permanent bans. Every one is saved and never removed from the record.
// Mutes and temporary bans end when their time runs out. A permanent ban ends only when the owner approves an appeal.
// A warning has no effect on access; it is only recorded.
const APPEAL_WINDOW_MS = 7 * 86400000;

function createModeration({ store, now = () => Date.now() }) {
  const punishments = new Map(); // id -> record
  const lifted = new Set();      // punishment IDs that were lifted by an approved appeal
  const appeals = new Map();     // ID -> appeal record
  let punishmentCount = 0;
  let appealCount = 0;

  for (const r of store.readAll('punishments').records) {
    if (r.type === 'punishment') {
      punishments.set(r.id, r);
      punishmentCount = Math.max(punishmentCount, parseInt(r.id.slice(2), 10));
    }
    if (r.type === 'lift') lifted.add(r.punishmentId);
    if (r.type === 'appeal') {
      appeals.set(r.id, { ...r, status: 'open' });
      appealCount = Math.max(appealCount, parseInt(r.id.slice(2), 10));
    }
    if (r.type === 'appeal-decision' && appeals.has(r.appealId)) appeals.get(r.appealId).status = r.decision;
  }

  function isActive(p, t) {
    if (p.kind === 'warn' || lifted.has(p.id)) return false;
    if (p.kind === 'permban') return true;
    return p.expiresAt > t;
  }

  // What the bot needs to know before it accepts a message from this account.
  function statusOf(discordId, t = now()) {
    const active = [...punishments.values()].filter(p => p.discordId === discordId && isActive(p, t));
    return {
      banned: active.some(p => p.kind === 'tempban' || p.kind === 'permban'),
      muted: active.some(p => p.kind === 'mute'),
      active
    };
  }

  async function apply({ discordId, kind, durationMs = null, reportId = null, by, at = now() }) {
    punishmentCount += 1;
    const record = {
      type: 'punishment',
      id: `P-${punishmentCount}`,
      kind,
      discordId,
      reportId,
      by,
      at: new Date(at).toISOString(),
      expiresAt: kind === 'mute' || kind === 'tempban' ? at + durationMs : null,
      permanent: kind === 'permban'
    };
    await store.append('punishments', record);
    punishments.set(record.id, record);
    return record;
  }

  function get(id) {
    return punishments.get(id) || null;
  }

  // The user asks for a review of one of their punishments. Once per punishment, within 7 days of it.
  async function appeal({ discordId, punishmentId, reason, at = now() }) {
    const p = punishments.get(punishmentId);
    if (!p || p.discordId !== discordId) return { ok: false, reason: 'That punishment is not on your account.' };
    if (p.kind === 'warn') return { ok: false, reason: 'Warnings cannot be appealed, because they have no effect.' };
    if (at - Date.parse(p.at) > APPEAL_WINDOW_MS) return { ok: false, reason: 'Appeals must be made within 7 days of the punishment.' };
    if ([...appeals.values()].some(a => a.punishmentId === punishmentId)) return { ok: false, reason: 'This punishment has already been appealed.' };
    appealCount += 1;
    const record = { type: 'appeal', id: `A-${appealCount}`, punishmentId, discordId, reason, at: new Date(at).toISOString(), kind: p.kind };
    await store.append('punishments', record);
    appeals.set(record.id, { ...record, status: 'open' });
    return { ok: true, appeal: appeals.get(record.id) };
  }

  // Approve lifts the punishment. Deny leaves it in place. Either way the decision is recorded.
  async function decideAppeal(appealId, decision, by, at = now()) {
    const a = appeals.get(appealId);
    if (!a || a.status !== 'open') return { ok: false, reason: 'This appeal is not open.' };
    if (decision === 'approve') {
      lifted.add(a.punishmentId);
      await store.append('punishments', { type: 'lift', punishmentId: a.punishmentId, by, at: new Date(at).toISOString() });
    }
    a.status = decision;
    await store.append('punishments', { type: 'appeal-decision', appealId, decision, by, at: new Date(at).toISOString() });
    return { ok: true, appeal: a };
  }

  return { apply, statusOf, get, appeal, decideAppeal, appealsFor: id => appeals.get(id) || null, historyFor: discordId => [...punishments.values()].filter(p => p.discordId === discordId), APPEAL_WINDOW_MS };
}

module.exports = { createModeration, APPEAL_WINDOW_MS };
