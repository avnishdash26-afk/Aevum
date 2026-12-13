const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '..', 'database', 'activity.json');
const PERIODS = ['daily', 'weekly', 'monthly', 'yearly'];

function defaultSettings() {
  return {
    dailyReset: '00:00',   // HH:MM UTC, moves the day/month/year boundary
    weeklyReset: '00:00',  // HH:MM UTC, moves the week boundary
    weeklyDay: 1,          // 0 = Sunday ... 6 = Saturday (1 = Monday)
    blacklistChannels: [],
    blacklistCategories: [],
    roleRewards: [],       // [{ count, roleId }]
  };
}

function loadData() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      fs.writeFileSync(DATA_PATH, '{}');
      return {};
    }
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load activity.json:', error);
    return {};
  }
}

function saveData(data) {
  try {
    fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save activity.json:', error);
  }
}

function ensureGuild(data, guildId) {
  if (!data[guildId]) data[guildId] = { channels: {}, users: {} };
  if (!data[guildId].channels) data[guildId].channels = {};
  if (!data[guildId].users) data[guildId].users = {};
  data[guildId].settings = { ...defaultSettings(), ...(data[guildId].settings || {}) };
  return data[guildId];
}

function parseHHMM(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

// Period keys for a timestamp, respecting the guild's reset times
function periodKeys(now, settings) {
  const dayShift = parseHHMM(settings.dailyReset) * 60000;
  const daily = new Date(now - dayShift).toISOString().slice(0, 10);

  const weekShift = parseHHMM(settings.weeklyReset) * 60000;
  const w = new Date(now - weekShift);
  const back = (w.getUTCDay() - (settings.weeklyDay ?? 1) + 7) % 7;
  w.setUTCDate(w.getUTCDate() - back);
  const weekly = w.toISOString().slice(0, 10);

  return { daily, weekly, monthly: daily.slice(0, 7), yearly: daily.slice(0, 4) };
}

// Users are stored as { all, daily:{k,n}, weekly:{k,n}, monthly:{k,n}, yearly:{k,n} }.
// Older entries were plain numbers, so they are converted on read.
function normalizeUser(raw) {
  const empty = {
    all: 0,
    daily: { k: null, n: 0 },
    weekly: { k: null, n: 0 },
    monthly: { k: null, n: 0 },
    yearly: { k: null, n: 0 },
  };
  if (typeof raw === 'number') return { ...empty, all: raw };
  return { ...empty, ...(raw || {}) };
}

// Adds delta to every period bucket; a bucket whose key changed restarts from 0
function bump(user, keys, delta) {
  for (const p of PERIODS) {
    if (user[p].k !== keys[p]) user[p] = { k: keys[p], n: 0 };
    user[p].n = Math.max(0, user[p].n + delta);
  }
}

function currentCount(user, period, keys) {
  return user[period].k === keys[period] ? user[period].n : 0;
}

// Called for every counted message. Returns { counted, rewards: [roleId] }
function recordMessage(guildId, channelId, userId, categoryId = null, now = Date.now()) {
  const data = loadData();
  const g = ensureGuild(data, guildId);
  const s = g.settings;

  if (s.blacklistChannels.includes(channelId) || (categoryId && s.blacklistCategories.includes(categoryId))) {
    return { counted: false, rewards: [] };
  }

  g.channels[channelId] = (g.channels[channelId] || 0) + 1;

  const user = normalizeUser(g.users[userId]);
  const before = user.all;
  user.all += 1;
  bump(user, periodKeys(now, s), 1);
  g.users[userId] = user;
  saveData(data);

  const rewards = s.roleRewards.filter(r => before < r.count && user.all >= r.count).map(r => r.roleId);
  return { counted: true, rewards };
}

function getCounts(guildId, userId, now = Date.now()) {
  const data = loadData();
  const g = ensureGuild(data, guildId);
  const user = normalizeUser(g.users[userId]);
  const keys = periodKeys(now, g.settings);
  return {
    all: user.all,
    daily: currentCount(user, 'daily', keys),
    weekly: currentCount(user, 'weekly', keys),
    monthly: currentCount(user, 'monthly', keys),
    yearly: currentCount(user, 'yearly', keys),
  };
}

// Admin add (delta > 0) or remove (delta < 0). Never goes below zero.
function adjustMessages(guildId, userId, delta, now = Date.now()) {
  const data = loadData();
  const g = ensureGuild(data, guildId);
  const user = normalizeUser(g.users[userId]);
  user.all = Math.max(0, user.all + delta);
  bump(user, periodKeys(now, g.settings), delta);
  g.users[userId] = user;
  saveData(data);
  return user.all;
}

// Clears one user (userId) or everyone (userId = null) in the guild
function clearMessages(guildId, userId = null) {
  const data = loadData();
  const g = ensureGuild(data, guildId);
  if (userId) {
    const existed = Boolean(g.users[userId]);
    delete g.users[userId];
    saveData(data);
    return existed ? 1 : 0;
  }
  const count = Object.keys(g.users).length;
  g.users = {};
  saveData(data);
  return count;
}

function getUserMessageCount(guildId, userId) {
  const data = loadData();
  return normalizeUser(data[guildId]?.users?.[userId]).all;
}

function getChannelMessageCount(guildId, channelId) {
  const data = loadData();
  return data[guildId]?.channels?.[channelId] || 0;
}

function getMostActiveChannel(guildId) {
  const data = loadData();
  const channels = data[guildId]?.channels;
  if (!channels || Object.keys(channels).length === 0) return null;

  let topId = null;
  let topCount = -1;
  for (const [channelId, count] of Object.entries(channels)) {
    if (count > topCount) {
      topCount = count;
      topId = channelId;
    }
  }
  return { channelId: topId, count: topCount };
}

function getTopUsers(guildId, limit = 10) {
  const data = loadData();
  const users = data[guildId]?.users;
  if (!users) return [];
  return Object.entries(users)
    .map(([userId, raw]) => ({ userId, count: normalizeUser(raw).all }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

function getTopChannels(guildId, limit = 10) {
  const data = loadData();
  const channels = data[guildId]?.channels;
  if (!channels) return [];
  return Object.entries(channels)
    .map(([channelId, count]) => ({ channelId, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

function getSettings(guildId) {
  const data = loadData();
  return ensureGuild(data, guildId).settings;
}

function updateSettings(guildId, patch) {
  const data = loadData();
  const g = ensureGuild(data, guildId);
  Object.assign(g.settings, patch);
  saveData(data);
  return g.settings;
}

module.exports = {
  recordMessage,
  getCounts,
  adjustMessages,
  clearMessages,
  getUserMessageCount,
  getChannelMessageCount,
  getMostActiveChannel,
  getTopUsers,
  getTopChannels,
  getSettings,
  updateSettings,
};
