// Uses Node's built-in global fetch (Node 18+) — avoids version-mismatch
// issues with the node-fetch package (v3 is ESM-only and breaks require()).

async function fetchGif(source, endpoint) {
  try {
    if (source === 'waifu') {
      const res = await fetch(`https://api.waifu.pics/sfw/${endpoint}`);
      if (!res.ok) throw new Error(`waifu.pics request failed (${res.status})`);
      const data = await res.json();
      return data.url;
    }

    if (source === 'nekos') {
      const res = await fetch(`https://nekos.best/api/v2/${endpoint}`, {
        headers: { 'User-Agent': 'mega-bot (discord.js)' },
      });
      if (!res.ok) throw new Error(`nekos.best request failed (${res.status})`);
      const data = await res.json();
      return data.results?.[0]?.url || null;
    }

    if (source === 'gifukai') {
      const res = await fetch(`https://api.gifukai.com/v1/${endpoint}`);
      if (!res.ok) throw new Error(`gifukai.com request failed (${res.status})`);
      const data = await res.json();
      return data.url || null;
    }

    if (source === 'waifuit') {
      const token = process.env.WAIFU_IT_TOKEN;
      if (!token) throw new Error('WAIFU_IT_TOKEN not set in .env');
      const res = await fetch(`https://waifu.it/api/v4/${endpoint}`, {
        headers: { Authorization: token },
      });
      if (!res.ok) throw new Error(`waifu.it request failed (${res.status})`);
      const data = await res.json();
      return data.url || data.message?.url || null;
    }

    throw new Error(`Unknown gif source: ${source}`);
  } catch (error) {
    // error.cause holds the real underlying reason (DNS failure, connection
    // refused, TLS error, etc.) — the top-level message alone just says "fetch failed"
    if (error.cause) {
      console.error('❌ Underlying fetch error cause:', error.cause);
    }
    throw error;
  }
}

module.exports = { fetchGif };
