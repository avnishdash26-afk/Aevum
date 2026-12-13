// Owner bypass, per server. On by default. Kept in database/bypass.json on the host.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'database', 'bypass.json');

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, '{}');
      return {};
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load bypass.json:', error);
    return {};
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save bypass.json:', error);
  }
}

// True unless the owner has turned bypass off for this server
function isOn(guildId) {
  const value = load()[String(guildId)];
  return value === undefined ? true : value;
}

function setOn(guildId, on) {
  const data = load();
  data[String(guildId)] = Boolean(on);
  save(data);
}

module.exports = { isOn, setOn };
