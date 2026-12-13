'use strict';
// Per-server settings for !code, kept in database/code_settings.json on the host
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'database', 'code_settings.json');

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, '{}');
      return {};
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load code_settings.json:', error);
    return {};
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save code_settings.json:', error);
  }
}

// Prompt enhancing is off unless a server turns it on
function promptEnhancing(guildId) {
  return Boolean(load()[String(guildId)]?.promptEnhancing);
}

function setPromptEnhancing(guildId, on) {
  const data = load();
  data[String(guildId)] = { ...(data[String(guildId)] || {}), promptEnhancing: Boolean(on) };
  save(data);
}

module.exports = { promptEnhancing, setPromptEnhancing };
