// Keyless Mojang lookups (live data, no caching)
const USER_AGENT = 'mega-bot (discord.js)';

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (res.status === 204 || res.status === 404) return null;
  if (!res.ok) throw new Error(`Mojang request failed (${res.status})`);
  return res.json();
}

// Username -> { uuid, name }, or null when the account does not exist
async function lookupUsername(username) {
  const data = await getJson(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`);
  if (!data || !data.id) return null;
  return { uuid: data.id, name: data.name };
}

// UUID -> skin and cape URLs and skin model (classic or slim)
async function getProfile(uuid) {
  const data = await getJson(`https://sessionserver.mojang.com/session/minecraft/profile/${uuid}`);
  if (!data) return null;
  const prop = (data.properties || []).find(p => p.name === 'textures');
  if (!prop) return { skinUrl: null, capeUrl: null, skinModel: 'classic' };
  const textures = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8')).textures || {};
  return {
    skinUrl: textures.SKIN?.url || null,
    capeUrl: textures.CAPE?.url || null,
    skinModel: textures.SKIN?.metadata?.model === 'slim' ? 'slim' : 'classic'
  };
}

// UUID -> name history (the first entry has no changedToAt)
async function getNameHistory(uuid) {
  const data = await getJson(`https://api.mojang.com/user/profiles/${uuid}/names`);
  return Array.isArray(data) ? data : [];
}

// Downloads an image file as a Buffer
async function fetchBuffer(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Image request failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

module.exports = { lookupUsername, getProfile, getNameHistory, fetchBuffer };
