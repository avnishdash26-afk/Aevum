'use strict';
// Helpers: trusted people who can make moderation decisions when the owner is not there.
// Only the owner adds, changes or removes helpers. Each helper gets a preset, or custom powers and limits.
// Permanent bans are owner-only, whatever the preset.
const DAY = 86400000;
const PRESETS = {
  viewer: { powers: [], caps: {} },
  moderator: { powers: ['warn', 'mute'], caps: { mute: 7 * DAY } },
  senior: { powers: ['warn', 'mute', 'tempban'], caps: { mute: 30 * DAY, tempban: 30 * DAY } },
  full: { powers: ['warn', 'mute', 'tempban', 'dismiss'], caps: { mute: 365 * DAY, tempban: 365 * DAY } }
};
const POWERS = ['warn', 'mute', 'tempban', 'dismiss'];

function createHelpers({ store, ownerId }) {
  const helpers = new Map();
  for (const r of store.readAll('helpers').records) {
    if (r.type === 'helper-set') helpers.set(r.discordId, r);
    if (r.type === 'helper-removed') helpers.delete(r.discordId);
  }

  async function set(discordId, { preset = null, powers = null, caps = null }, by) {
    const base = preset ? PRESETS[preset] : { powers: [], caps: {} };
    const chosenPowers = powers || base.powers;
    if (!chosenPowers.every(p => POWERS.includes(p))) throw new Error(`Powers must be from: ${POWERS.join(', ')}`);
    const record = { type: 'helper-set', discordId, preset: preset || 'custom', powers: chosenPowers, caps: caps || base.caps, by, at: new Date().toISOString() };
    await store.append('helpers', record);
    helpers.set(discordId, record);
    return record;
  }

  async function remove(discordId, by) {
    if (!helpers.has(discordId)) return false;
    await store.append('helpers', { type: 'helper-removed', discordId, by, at: new Date().toISOString() });
    helpers.delete(discordId);
    return true;
  }

  // Can this person make this decision? The owner can do anything. Helpers can do what their role allows, within their limits.
  function canDecide(actorId, power, durationMs = null) {
    if (actorId === ownerId) return { ok: true };
    if (power === 'permban') return { ok: false, reason: 'Only the owner can make a permanent ban.' };
    const helper = helpers.get(actorId);
    if (!helper) return { ok: false, reason: 'You are not a GAN helper.' };
    if (!helper.powers.includes(power)) return { ok: false, reason: `Your role does not allow ${power}.` };
    const cap = helper.caps?.[power];
    if (durationMs != null && cap && durationMs > cap) return { ok: false, reason: `Your limit for ${power} is ${Math.round(cap / DAY)} day(s).` };
    return { ok: true };
  }

  return { set, remove, get: id => helpers.get(id) || null, list: () => [...helpers.values()], canDecide, PRESETS, POWERS };
}

module.exports = { createHelpers, PRESETS, POWERS };
