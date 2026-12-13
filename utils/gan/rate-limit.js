'use strict';
// Limits how often one real Discord account can have messages relayed across all GAN servers.
// Limits: two messages every 2 seconds, at most 20 per minute, at most 300 per hour.
// The counts are kept in memory, so they start again after a restart.
const LIMITS = [
  { windowMs: 2 * 1000, max: 2, label: 'You can send 2 messages every 2 seconds.' },
  { windowMs: 60 * 1000, max: 20, label: 'You can send 20 messages per minute.' },
  { windowMs: 60 * 60 * 1000, max: 300, label: 'You can send 300 messages per hour.' }
];

function createRateLimiter(limits = LIMITS) {
  const history = new Map(); // key -> timestamps of relayed messages, newest last
  const longest = Math.max(...limits.map(l => l.windowMs));

  // Returns { allowed: true } or { allowed: false, waitMs, reason }.
  function check(key, now = Date.now()) {
    const times = (history.get(key) || []).filter(t => now - t < longest);
    history.set(key, times);
    for (const limit of limits) {
      const inWindow = times.filter(t => now - t < limit.windowMs);
      if (inWindow.length >= limit.max) {
        const oldest = inWindow[0];
        return { allowed: false, waitMs: oldest + limit.windowMs - now, reason: limit.label };
      }
    }
    return { allowed: true };
  }

  function record(key, now = Date.now()) {
    const times = history.get(key) || [];
    times.push(now);
    history.set(key, times);
  }

  return { check, record };
}

module.exports = { createRateLimiter, LIMITS };
