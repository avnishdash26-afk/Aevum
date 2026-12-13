'use strict';
// Name, avatar and server-name history. Each change closes the previous value and starts a new one.
// A username or display name change, or a server name change, marks the old admin posts for a refresh.
// The refresh itself runs later, when the send queue is idle (see index.js).
// Avatar changes are only logged to the avatar channel. Admin posts keep the picture from when the message was sent.

function listFor(map, key) {
  if (!map.has(key)) map.set(key, []);
  return map.get(key);
}

function createProfiles(store) {
  const names = new Map();   // `${discordId}:${field}` -> [{ value, from, till }]
  const avatars = new Map(); // discordId -> [{ value: url, hash, from, till }]
  const guilds = new Map();  // guildId -> [{ value, from, till }]
  const dirtyUsers = new Set();
  const dirtyGuilds = new Set();

  // Closes the last entry at `at` and adds a new one.
  const push = (list, value, at, extra = {}) => {
    const last = list[list.length - 1];
    if (last) last.till = at;
    list.push({ value, from: at, till: null, ...extra });
  };

  for (const r of store.readAll('profiles').records) {
    if (r.type === 'name') push(listFor(names, `${r.discordId}:${r.field}`), r.value, r.at);
    if (r.type === 'avatar') push(listFor(avatars, r.discordId), r.url, r.at, { hash: r.hash });
    if (r.type === 'guild') push(listFor(guilds, r.guildId), r.value, r.at);
  }

  const lastOf = list => list[list.length - 1] || null;

  // Looks at one message and records anything that changed. Returns the changes found.
  async function observe(msg, at = new Date().toISOString()) {
    const changes = [];
    const id = msg.discordId;

    for (const [field, value] of [['username', msg.authorName], ['display', msg.displayName]]) {
      if (!value) continue;
      const list = listFor(names, `${id}:${field}`);
      const last = lastOf(list);
      if (!last || last.value !== value) {
        push(list, value, at);
        await store.append('profiles', { type: 'name', discordId: id, field, value, at });
        if (last) dirtyUsers.add(id);
      }
    }

    if (msg.avatarHash) {
      const list = listFor(avatars, id);
      const last = lastOf(list);
      if (!last || last.hash !== msg.avatarHash) {
        push(list, msg.avatarUrl || null, at, { hash: msg.avatarHash });
        await store.append('profiles', { type: 'avatar', discordId: id, hash: msg.avatarHash, url: msg.avatarUrl || null, at });
        if (last) changes.push({ kind: 'avatar', discordId: id, oldUrl: last.value, newUrl: msg.avatarUrl || null, at });
      }
    }

    if (msg.guildId && msg.guildName) {
      const list = listFor(guilds, msg.guildId);
      const last = lastOf(list);
      if (!last || last.value !== msg.guildName) {
        push(list, msg.guildName, at);
        await store.append('profiles', { type: 'guild', guildId: msg.guildId, value: msg.guildName, at });
        if (last) dirtyGuilds.add(msg.guildId);
      }
    }

    return changes;
  }

  const current = (discordId, field) => lastOf(names.get(`${discordId}:${field}`) || [])?.value || null;
  const currentGuild = guildId => lastOf(guilds.get(guildId) || [])?.value || null;
  const historyOf = (discordId, field) => (names.get(`${discordId}:${field}`) || []).map(e => ({ ...e }));
  const historyGuild = guildId => (guilds.get(guildId) || []).map(e => ({ ...e }));

  // Every sent message whose user or server changed, then clears the marks. Returns the message numbers.
  function takeDirtySeqs(events) {
    const seqs = [];
    for (const e of events) {
      if (e.type === 'sent' && (dirtyUsers.has(e.discordId) || dirtyGuilds.has(e.guildId))) seqs.push(e.seq);
    }
    dirtyUsers.clear();
    dirtyGuilds.clear();
    return [...new Set(seqs)];
  }

  const markGuild = guildId => dirtyGuilds.add(guildId);

  return { observe, current, currentGuild, historyOf, historyGuild, takeDirtySeqs, markGuild };
}

module.exports = { createProfiles };
