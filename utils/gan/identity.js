'use strict';
// Registration: each Discord account gets one anonymous ID, which stays the same on every server.
// The real account behind each ID is kept only for moderation.
const { generateAnonId } = require('./anon-id');
const { withLock } = require('./mutex');

const MIN_ACCOUNT_AGE_MS = 90 * 24 * 60 * 60 * 1000; // three months, counted as 90 days

function createIdentities(store) {
  const byDiscord = new Map();
  const byAnon = new Map();
  const registeredAt = new Map();
  for (const r of store.readAll('identities').records) {
    if (r.type === 'registered') {
      byDiscord.set(r.discordId, r.anonId);
      byAnon.set(r.anonId, r.discordId);
      registeredAt.set(r.discordId, r.at);
    }
  }

  // Returns the existing ID, or creates one. Runs one registration at a time, so a double click can't make two IDs.
  function register(discordId, now = Date.now()) {
    return withLock('identity', async () => {
      if (byDiscord.has(discordId)) return { anonId: byDiscord.get(discordId), isNew: false };
      const anonId = generateAnonId(id => byAnon.has(id));
      await store.append('identities', { type: 'registered', discordId, anonId, at: new Date(now).toISOString() });
      byDiscord.set(discordId, anonId);
      byAnon.set(anonId, discordId);
      registeredAt.set(discordId, new Date(now).toISOString());
      return { anonId, isNew: true };
    });
  }

  return {
    register,
    anonFor: discordId => byDiscord.get(discordId) || null,
    discordFor: anonId => byAnon.get(anonId) || null,
    registeredAt: discordId => registeredAt.get(discordId) || null,
    count: () => byDiscord.size
  };
}

// True if the Discord account is old enough to join GAN.
function accountOldEnough(createdAtMs, now = Date.now()) {
  return now - createdAtMs >= MIN_ACCOUNT_AGE_MS;
}

module.exports = { createIdentities, accountOldEnough, MIN_ACCOUNT_AGE_MS };
