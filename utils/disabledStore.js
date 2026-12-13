// Commands turned off per channel. Kept in database/disabled.json on the host.
// Each channel holds: all (every command off), names (commands off), enabled (exceptions while all is on).
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'database', 'disabled.json');

// These can never be turned off, so nobody locks themselves out of managing the channel
const PROTECTED = new Set(['disable', 'enable', 'disabled', 'help']);

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, '{}');
      return {};
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load disabled.json:', error);
    return {};
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save disabled.json:', error);
  }
}

function entry(data, guildId, channelId) {
  const guild = data[String(guildId)] || {};
  return guild[String(channelId)] || { all: false, names: [], enabled: [] };
}

function write(data, guildId, channelId, value) {
  data[String(guildId)] = data[String(guildId)] || {};
  data[String(guildId)][String(channelId)] = value;
  save(data);
}

function isProtected(name) {
  return PROTECTED.has(name);
}

// True if the command is off in this channel. Protected commands are never off.
function isDisabled(guildId, channelId, name) {
  if (isProtected(name)) return false;
  const data = load();
  const current = entry(data, guildId, channelId);
  if (current.all) return !current.enabled.includes(name);
  return current.names.includes(name);
}

// Turns one command off. Returns false if it was already off.
function disable(guildId, channelId, name) {
  const data = load();
  const current = entry(data, guildId, channelId);
  if (isDisabled(guildId, channelId, name)) return false;
  if (current.all) {
    current.enabled = current.enabled.filter(n => n !== name);
  } else {
    current.names = [...current.names, name];
  }
  write(data, guildId, channelId, current);
  return true;
}

// Turns one command back on. Returns false if it was not off.
function enable(guildId, channelId, name) {
  const data = load();
  const current = entry(data, guildId, channelId);
  if (!isDisabled(guildId, channelId, name)) return false;
  if (current.all) {
    current.enabled = [...current.enabled, name];
  } else {
    current.names = current.names.filter(n => n !== name);
  }
  write(data, guildId, channelId, current);
  return true;
}

// Turns every command off in this channel, except the protected ones
function disableAll(guildId, channelId) {
  const data = load();
  write(data, guildId, channelId, { all: true, names: [], enabled: [] });
}

// Turns every command back on in this channel
function enableAll(guildId, channelId) {
  const data = load();
  write(data, guildId, channelId, { all: false, names: [], enabled: [] });
}

// Commands that are off in this channel, for display
function list(guildId, channelId) {
  const data = load();
  const current = entry(data, guildId, channelId);
  return { all: current.all, names: current.names, enabled: current.enabled };
}

module.exports = { isDisabled, disable, enable, disableAll, enableAll, list, isProtected, PROTECTED };
