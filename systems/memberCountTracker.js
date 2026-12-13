const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '..', 'database', 'membercount.json');

function loadData() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      fs.writeFileSync(DATA_PATH, '{}');
      return {};
    }
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load membercount.json:', error);
    return {};
  }
}

function saveData(data) {
  try {
    fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save membercount.json:', error);
  }
}

function todayKey() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

// Records today's count for this guild, once per day (first call each day locks it in)
function recordSnapshot(guildId, count) {
  const data = loadData();
  if (!data[guildId]) data[guildId] = {};

  const key = todayKey();
  if (data[guildId][key] === undefined) {
    data[guildId][key] = count;
    saveData(data);
  }
}

// Finds the closest recorded snapshot on or before targetDate, searching up to `tolerance` extra days back
function findSnapshotNear(guildData, targetDate, tolerance = 3) {
  for (let offset = 0; offset <= tolerance; offset++) {
    const d = new Date(targetDate);
    d.setDate(d.getDate() - offset);
    const key = d.toISOString().slice(0, 10);
    if (guildData[key] !== undefined) return guildData[key];
  }
  return null;
}

// Returns { value, hasData } — the count change vs `daysAgo` days ago
function getGrowth(guildId, currentCount, daysAgo) {
  const data = loadData();
  const guildData = data[guildId];
  if (!guildData) return { value: null, hasData: false };

  const target = new Date();
  target.setDate(target.getDate() - daysAgo);

  const past = findSnapshotNear(guildData, target);
  if (past === null) return { value: null, hasData: false };

  return { value: currentCount - past, hasData: true };
}

module.exports = { recordSnapshot, getGrowth };
