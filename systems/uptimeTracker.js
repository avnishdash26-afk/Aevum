const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '..', 'database', 'uptime.json');

function loadData() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      fs.writeFileSync(DATA_PATH, '{}');
      return {};
    }
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load uptime.json:', error);
    return {};
  }
}

function saveData(data) {
  try {
    fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save uptime.json:', error);
  }
}

function getLongestStreak() {
  const data = loadData();
  return data.longestStreak || 0;
}

// Call this right before shutdown — compares this session's uptime
// against the recorded best and updates it if this run was longer.
function recordSessionOnShutdown(currentUptimeSeconds) {
  const data = loadData();
  if (currentUptimeSeconds > (data.longestStreak || 0)) {
    data.longestStreak = currentUptimeSeconds;
    saveData(data);
  }
}

module.exports = { getLongestStreak, recordSessionOnShutdown };
