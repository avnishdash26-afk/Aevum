'use strict';
// Calls Groq with the GROQ_API_KEY from .env (your own key). Returns the parsed JSON reply.
// If Groq says the rate limit is reached, it waits the time Groq asks for, then tries again.
const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-oss-20b';
const TIMEOUT_MS = 15000;
const MAX_TRIES = 4;

const sleep = ms => new Promise(r => setTimeout(r, ms));

// "Please try again in 7.34s" or "in 224.99ms" -> milliseconds
function retryDelay(body) {
  const m = body.match(/try again in ([\d.]+)(ms|s)/i);
  if (!m) return 10000;
  const value = parseFloat(m[1]);
  return (m[2].toLowerCase() === 'ms' ? value : value * 1000) + 500;
}

async function groqJson(messages, maxTokens = 400) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY is not set in .env');

  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.GROQ_MODEL || DEFAULT_MODEL,
          messages,
          max_tokens: maxTokens,
          temperature: 0.4,
          reasoning_effort: 'medium'
        }),
        signal: controller.signal
      });
      if (res.status === 429 && attempt < MAX_TRIES) {
        const body = await res.text().catch(() => '');
        await sleep(retryDelay(body));
        continue;
      }
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Groq responded ${res.status}: ${body.slice(0, 300)}`);
      }
      const data = await res.json();
      const text = data.choices?.[0]?.message?.content || '';
      const match = text.match(/\{[\s\S]*\}/);
      return JSON.parse(match ? match[0] : '{}');
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Groq rate limit still reached after retries');
}

module.exports = { groqJson };
