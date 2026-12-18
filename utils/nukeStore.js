// Channels protected from !nuke, per server. Kept in database/nuke.json on the host.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'database', 'nuke.json');

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, '{}');
      return {};
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load nuke.json:', error);
    return {};
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save nuke.json:', error);
  }
}

function protectedList(guildId) {
  return load()[String(guildId)] || [];
}

function isProtected(guildId, channelId) {
  return protectedList(guildId).includes(String(channelId));
}

// Returns false if the channel was already protected
function protect(guildId, channelId) {
  const data = load();
  const list = data[String(guildId)] || [];
  if (list.includes(String(channelId))) return false;
  data[String(guildId)] = [...list, String(channelId)];
  save(data);
  return true;
}

// Returns false if the channel was not protected
function unprotect(guildId, channelId) {
  const data = load();
  const list = data[String(guildId)] || [];
  if (!list.includes(String(channelId))) return false;
  data[String(guildId)] = list.filter(id => id !== String(channelId));
  save(data);
  return true;
}

module.exports = { protectedList, isProtected, protect, unprotect };
