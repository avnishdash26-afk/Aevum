const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '..', 'database', 'aiReplySettings.json');

function loadData() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      fs.writeFileSync(DATA_PATH, '{}');
      return {};
    }
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load aiReplySettings.json:', error);
    return {};
  }
}

function saveData(data) {
  try {
    fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save aiReplySettings.json:', error);
  }
}

function getAiReplyEnabled(guildId) {
  const data = loadData();
  return Boolean(data[guildId]);
}

function setAiReplyEnabled(guildId, enabled) {
  const data = loadData();
  data[guildId] = enabled;
  saveData(data);
}

module.exports = { getAiReplyEnabled, setAiReplyEnabled };
