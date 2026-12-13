'use strict';
// Answers AI requests with contributed keys first, then falls back to the bot owner's keys (utils/aiClient.js).
// Only providers with an OpenAI-style chat endpoint are used here.
// `stats` (optional) collects token usage and every attempt, for the !code log.
const store = require('./apiKeyStore');
const { getChatCompletion } = require('./aiClient');

const CHAT = {
  openai: { name: 'OpenAI', baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  groq: { name: 'Groq', baseURL: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b' },
  openrouter: { name: 'OpenRouter', baseURL: 'https://openrouter.ai/api/v1', model: 'openrouter/free' },
  deepseek: { name: 'DeepSeek', baseURL: 'https://api.deepseek.com', model: 'deepseek-chat' },
  nararouter: { name: 'NaraRouter', baseURL: 'https://router.bynara.id/v1', model: 'glm-5.3-free' }
};

const shuffle = list => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

function addUsage(stats, usage) {
  if (!stats || !usage) return;
  const prompt = usage.prompt_tokens || 0;
  const completion = usage.completion_tokens || 0;
  stats.tokens.prompt += prompt;
  stats.tokens.completion += completion;
  stats.tokens.total += usage.total_tokens || prompt + completion;
  stats.tokens.reported = true;
}

const note = (stats, provider, outcome) => {
  if (stats) stats.attempts.push({ provider, outcome });
};

// Reads the token limit headers a provider sends back (remaining, limit, reset)
function readLimits(headers) {
  const remaining = headers.get('x-ratelimit-remaining-tokens');
  const limit = headers.get('x-ratelimit-limit-tokens');
  const reset = headers.get('x-ratelimit-reset-tokens');
  return remaining || limit ? { remaining, limit, reset } : null;
}

// Reasoning models (gpt-oss on Groq) spend tokens thinking, so keep their thinking short and allow long answers
function requestBody(providerId, model, messages) {
  const body = { model, messages, max_tokens: 16000 };
  if (providerId === 'groq') body.reasoning_effort = 'low';
  return body;
}

async function askWithContributedKeys(messages, stats) {
  // Working keys first, then keys marked out of credit (they may have recovered). Dead keys are skipped.
  const usable = store.listRecords().filter(r => CHAT[r.providerId] && r.status !== 'dead');
  const working = [...shuffle(usable.filter(r => r.status === 'working')), ...shuffle(usable.filter(r => r.status === 'exhausted'))];
  if (working.length === 0) {
    console.error('❌ No usable contributed key for the pool (none saved, or all dead)');
    note(stats, 'community keys', 'none usable');
    return null;
  }

  for (const record of working) {
    const cfg = CHAT[record.providerId];
    let key = null;
    try {
      key = store.keyFor(record.id);
    } catch (error) {
      console.error('❌ Could not decrypt a pooled key:', error.message);
      note(stats, cfg.name, 'could not decrypt');
      continue;
    }

    let res;
    try {
      res = await fetch(`${cfg.baseURL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(requestBody(record.providerId, cfg.model, messages)),
        signal: AbortSignal.timeout(30000)
      });
    } catch (error) {
      key = null;
      note(stats, cfg.name, error.name === 'TimeoutError' || error.name === 'AbortError' ? 'timed out' : 'network error');
      continue;
    }
    key = null;

    if (res.ok) {
      const data = await res.json().catch(() => null);
      const choice = data?.choices?.[0];
      const text = choice?.message?.content;
      if (choice?.finish_reason === 'length') console.error(`❌ Pooled ${cfg.name} answer was cut off by the token limit`);
      if (text) {
        addUsage(stats, data.usage);
        note(stats, cfg.name, 'answered');
        return { text, provider: `${cfg.name} (community key)`, model: cfg.model, usage: data.usage || null, source: 'community', finishReason: choice?.finish_reason || null, limits: readLimits(res.headers) };
      }
      note(stats, cfg.name, 'empty reply');
      continue;
    }

    note(stats, cfg.name, `HTTP ${res.status}`);
    if (res.status === 402 || res.status === 429) store.setStatus(record.id, 'exhausted');
    else if (res.status === 401 || res.status === 403) store.setStatus(record.id, 'dead');
    else console.error(`❌ Pooled ${cfg.name} request failed (${res.status}) with model ${cfg.model}`);
  }
  return null;
}

// Returns { text, provider, model, usage, source } or null when nothing could answer
async function askAI(messages, stats = null) {
  const pooled = await askWithContributedKeys(messages, stats);
  if (pooled) return pooled;

  const own = await getChatCompletion(messages).catch(() => null);
  note(stats, 'owner keys', own ? 'answered' : 'failed');
  if (!own) return null;
  addUsage(stats, own.usage);
  return { text: own.text, provider: own.provider, model: own.model || null, usage: own.usage || null, source: 'owner', finishReason: own.finishReason || null, limits: own.limits || null };
}

module.exports = { askAI };
