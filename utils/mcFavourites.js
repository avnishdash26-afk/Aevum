// Saved servers per user, kept in database/mc_favourites.json on the host
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'database', 'mc_favourites.json');
const MAX_PER_USER = 25;

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, '{}');
      return {};
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load mc_favourites.json:', error);
    return {};
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save mc_favourites.json:', error);
  }
}

function list(userId) {
  return load()[String(userId)] || [];
}

function has(userId, address) {
  return list(userId).includes(address);
}

// Adds or removes a server. Returns { ok, on } or { ok: false, reason }
function toggle(userId, address) {
  const data = load();
  const key = String(userId);
  const current = data[key] || [];
  if (current.includes(address)) {
    data[key] = current.filter(a => a !== address);
    if (data[key].length === 0) delete data[key];
    save(data);
    return { ok: true, on: false };
  }
  if (current.length >= MAX_PER_USER) return { ok: false, reason: 'limit' };
  data[key] = [...current, address];
  save(data);
  return { ok: true, on: true };
}

module.exports = { list, has, toggle, MAX_PER_USER };
