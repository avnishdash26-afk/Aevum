// No-prefix access, per server, plus the owner's worldwide block list. Kept in database/noprefix.json on the host.
const fs = require('fs');
const path = require('path');
const config = require('../config');

const FILE = path.join(__dirname, '..', 'database', 'noprefix.json');
const DURATIONS = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };
const CHECK_EVERY_MS = 60 * 1000;

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, JSON.stringify({ access: {}, blocked: {} }, null, 2));
      return { access: {}, blocked: {} };
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    const data = raw.trim() ? JSON.parse(raw) : {};
    return { access: data.access || {}, blocked: data.blocked || {} };
  } catch (error) {
    console.error('❌ Failed to load noprefix.json:', error);
    return { access: {}, blocked: {} };
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save noprefix.json:', error);
  }
}

// "30s", "10m", "2h", "7d" or "permanent". Returns { expires } (null = permanent) or { error }.
function parseDuration(text) {
  const value = String(text || '').trim().toLowerCase();
  if (value === 'permanent') return { expires: null, label: 'permanent' };
  const match = value.match(/^(\d+)([smhd])$/);
  if (!match) return { error: 'Use a number and a unit, such as 30s, 10m, 2h or 7d, or the word permanent.' };
  const amount = parseInt(match[1], 10);
  if (amount <= 0) return { error: 'The duration must be more than zero.' };
  return { expires: Date.now() + amount * DURATIONS[match[2]], label: `${amount}${match[2]}` };
}

function isBlocked(userId) {
  return Boolean(load().blocked[String(userId)]);
}

function hasAccess(guildId, userId) {
  const data = load();
  const entry = data.access[String(guildId)]?.[String(userId)];
  if (!entry) return false;
  if (entry.expires !== null && entry.expires <= Date.now()) return false;
  return true;
}

// Grants access in one server. Returns the saved record.
function grant(guildId, userId, { expires, label }, by) {
  const data = load();
  const guild = (data.access[String(guildId)] = data.access[String(guildId)] || {});
  const record = { expires, label, grantedBy: String(by), grantedAt: Date.now() };
  guild[String(userId)] = record;
  save(data);
  return record;
}

function revoke(guildId, userId) {
  const data = load();
  const guild = data.access[String(guildId)];
  if (!guild || !guild[String(userId)]) return false;
  delete guild[String(userId)];
  if (Object.keys(guild).length === 0) delete data.access[String(guildId)];
  save(data);
  return true;
}

// Everyone with access in one server, expired entries left out
function listGuild(guildId) {
  const guild = load().access[String(guildId)] || {};
  return Object.entries(guild)
    .filter(([, entry]) => entry.expires === null || entry.expires > Date.now())
    .map(([userId, entry]) => ({ userId, ...entry }));
}

// Everyone with access in every server, for the bot owner
function listAll() {
  const data = load();
  const rows = [];
  for (const [guildId, users] of Object.entries(data.access)) {
    for (const [userId, entry] of Object.entries(users)) {
      if (entry.expires === null || entry.expires > Date.now()) rows.push({ guildId, userId, ...entry });
    }
  }
  return rows;
}

// Blocks a user worldwide and removes their access in every server
function block(userId, by) {
  const data = load();
  data.blocked[String(userId)] = { blockedBy: String(by), blockedAt: Date.now() };
  let removed = 0;
  for (const [guildId, users] of Object.entries(data.access)) {
    if (users[String(userId)]) {
      delete users[String(userId)];
      removed += 1;
      if (Object.keys(users).length === 0) delete data.access[guildId];
    }
  }
  save(data);
  return { removed };
}

function unblock(userId) {
  const data = load();
  if (!data.blocked[String(userId)]) return false;
  delete data.blocked[String(userId)];
  save(data);
  return true;
}

function blocklist() {
  return Object.entries(load().blocked).map(([userId, entry]) => ({ userId, ...entry }));
}

// Removes expired access and returns what was removed, so it can be logged
function purgeExpired() {
  const data = load();
  const removed = [];
  for (const [guildId, users] of Object.entries(data.access)) {
    for (const [userId, entry] of Object.entries(users)) {
      if (entry.expires !== null && entry.expires <= Date.now()) {
        removed.push({ guildId, userId, expires: entry.expires });
        delete users[userId];
      }
    }
    if (Object.keys(users).length === 0) delete data.access[guildId];
  }
  if (removed.length) save(data);
  return removed;
}

module.exports = {
  parseDuration, isBlocked, hasAccess, grant, revoke, listGuild, listAll,
  block, unblock, blocklist, purgeExpired, CHECK_EVERY_MS
};
