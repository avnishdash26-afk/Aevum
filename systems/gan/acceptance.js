'use strict';
// First-message acceptance.
// The user's first message stays where it was sent. It is not relayed to other servers until the user clicks Accept.
// Reject means it is never relayed. Each held message is saved to the events record, so it survives a restart.
const RULES_VERSION = 1;

function createAcceptance(store) {
  const accepted = new Set();
  const acceptedMap = new Map();
  for (const r of store.readAll('identities').records) {
    if (r.type === 'accepted') { accepted.add(r.discordId); acceptedMap.set(r.discordId, r.at); }
  }

  // Finds a held message that is still waiting for an answer. If the user edited it while it was held,
  // the newest text is returned, because that is the version that gets sent on Accept.
  function findHeld(discordId, messageId) {
    const events = store.readAll('events').records;
    const resolved = new Set(events.filter(e => e.type === 'hold-resolved').map(e => e.messageId));
    const held = events.filter(e => (e.type === 'held' || e.type === 'held-edit') && e.discordId === discordId && (!messageId || e.messageId === messageId));
    const last = held[held.length - 1];
    if (!last || resolved.has(last.messageId)) return null;
    return last;
  }

  return {
    RULES_VERSION,
    hasAccepted: discordId => accepted.has(discordId),
    acceptedAt: discordId => acceptedMap.get(discordId) || null,
    findHeld,

    // Saves a held message, so the user can accept it later.
    async hold(msg, at = new Date().toISOString()) {
      await store.append('events', { type: 'held', discordId: msg.discordId, guildId: msg.guildId, channelId: msg.channelId, messageId: msg.messageId, text: msg.content, at, accountCreatedMs: msg.accountCreatedMs ?? null, authorName: msg.authorName ?? null, displayName: msg.displayName ?? null, guildName: msg.guildName ?? null, channelName: msg.channelName ?? null, jumpUrl: msg.jumpUrl ?? null, avatarUrl: msg.avatarUrl ?? null });
    },

    // Saves an edit made while the message is still held. The newest text replaces the old one.
    async updateHold(msg, at = new Date().toISOString()) {
      await store.append('events', { type: 'held-edit', discordId: msg.discordId, guildId: msg.guildId, channelId: msg.channelId, messageId: msg.messageId, text: msg.content, at });
    },

    async accept(discordId, now = new Date().toISOString()) {
      accepted.add(discordId);
      await store.append('identities', { type: 'accepted', discordId, rulesVersion: RULES_VERSION, at: now });
    },

    async resolveHold(messageId, outcome) {
      await store.append('events', { type: 'hold-resolved', messageId, outcome, at: new Date().toISOString() });
    }
  };
}

module.exports = { createAcceptance, RULES_VERSION };
