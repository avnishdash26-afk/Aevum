// Keyless GIF source: nekos.best (the same service the action commands use)
const BASE = 'https://nekos.best/api/v2';
const USER_AGENT = 'mega-bot (discord.js)';
const CACHE_TTL_MS = 10 * 60 * 1000;
const AMOUNT = 10;

// GIF categories nekos.best serves (reaction words)
const GIF_CATEGORIES = [
  'angry', 'baka', 'bite', 'blush', 'bored', 'cry', 'cuddle', 'dance', 'facepalm', 'feed',
  'handhold', 'handshake', 'happy', 'highfive', 'hug', 'kick', 'kiss', 'laugh', 'lurk', 'nod',
  'nom', 'nope', 'pat', 'peck', 'poke', 'pout', 'punch', 'run', 'shoot', 'shrug',
  'slap', 'sleep', 'smile', 'smug', 'stare', 'think', 'thumbsup', 'tickle', 'wave', 'wink',
  'yawn', 'yeet'
];

// In-memory cache: lowercase query -> { source, results: [urls], expiresAt }
const cache = new Map();

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`nekos.best request failed (${res.status})`);
  return res.json();
}

// A category word returns random GIFs from it; any other text searches GIF metadata (anime titles, artists)
async function searchGifs(query) {
  const key = query.trim().toLowerCase();
  if (!key) return null;

  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached;

  try {
    const url = GIF_CATEGORIES.includes(key)
      ? `${BASE}/${key}?amount=${AMOUNT}`
      : `${BASE}/search?query=${encodeURIComponent(key)}&type=2&amount=${AMOUNT}`;
    const data = await getJson(url);
    const results = (data.results || []).map(r => r.url).filter(Boolean);
    if (results.length === 0) return null;

    const entry = { source: 'nekos.best', results, expiresAt: Date.now() + CACHE_TTL_MS };
    cache.set(key, entry);
    return entry;
  } catch (error) {
    console.error('❌ GIF search failed:', error.message);
    return null;
  }
}

function pickRandom(entry) {
  return entry.results[Math.floor(Math.random() * entry.results.length)];
}

module.exports = { searchGifs, pickRandom, GIF_CATEGORIES };
