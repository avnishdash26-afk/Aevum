// Per-server prefixes, kept in database/prefixes.json on the host. Servers without a custom prefix use the default.
const fs = require('fs');
const path = require('path');
const config = require('../config');

const FILE = path.join(__dirname, '..', 'database', 'prefixes.json');
const DEFAULT_PREFIX = config.prefix || '!';

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, '{}');
      return {};
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load prefixes.json:', error);
    return {};
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save prefixes.json:', error);
  }
}

// The prefix a server uses. Falls back to the default when none is set.
function getPrefix(guildId) {
  if (!guildId) return DEFAULT_PREFIX;
  return load()[String(guildId)] || DEFAULT_PREFIX;
}

// Sets a server's prefix. Setting the default removes the custom one.
function setPrefix(guildId, prefix) {
  const data = load();
  if (prefix === DEFAULT_PREFIX) delete data[String(guildId)];
  else data[String(guildId)] = prefix;
  save(data);
}

module.exports = { getPrefix, setPrefix, DEFAULT_PREFIX };
