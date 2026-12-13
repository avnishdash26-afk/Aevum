'use strict';
// Provider checks for contributed API keys. Each check is a cheap, read-only call
// confirmed against the provider's own documentation. Providers not yet confirmed are disabled.

const TIMEOUT_MS = 8000;

const bearer = key => ({ Authorization: `Bearer ${key}` });

const PROVIDERS = [
  { id: 'openai', name: 'OpenAI', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.openai.com/v1/models', headers: bearer(key) }) },
  { id: 'anthropic', name: 'Anthropic', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.anthropic.com/v1/models',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } }) },
  { id: 'gemini', name: 'Google Gemini', enabled: true,
    request: key => ({ method: 'GET', url: 'https://generativelanguage.googleapis.com/v1beta/models',
      headers: { 'x-goog-api-key': key } }) },
  { id: 'groq', name: 'Groq', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.groq.com/openai/v1/models', headers: bearer(key) }) },
  { id: 'openrouter', name: 'OpenRouter', enabled: true,
    request: key => ({ method: 'GET', url: 'https://openrouter.ai/api/v1/key', headers: bearer(key) }) },
  { id: 'deepseek', name: 'DeepSeek', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.deepseek.com/models', headers: bearer(key) }) },
  { id: 'mistral', name: 'Mistral', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.mistral.ai/v1/models', headers: bearer(key) }) },
  { id: 'xai', name: 'xAI (Grok)', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.x.ai/v1/models', headers: bearer(key) }) },
  { id: 'together', name: 'Together AI', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.together.xyz/v1/models', headers: bearer(key) }) },
  { id: 'nararouter', name: 'NaraRouter', enabled: true,
    request: key => ({ method: 'GET', url: 'https://router.bynara.id/v1/models', headers: bearer(key) }) },
  { id: 'moonshot', name: 'Moonshot (Kimi)', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.moonshot.ai/v1/models', headers: bearer(key) }) },
  { id: 'minimax', name: 'MiniMax', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.minimax.io/v1/models', headers: bearer(key) }) },
  { id: 'morph', name: 'Morph', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.morphllm.com/v1/models', headers: bearer(key) }) },
  { id: 'cohere', name: 'Cohere', enabled: true,
    request: key => ({ method: 'GET', url: 'https://api.cohere.com/v1/models', headers: bearer(key) }) },
  // Not enabled yet: the list call needs an account or the check needs a paid request with a model name we have not confirmed
  { id: 'aimlapi', name: 'AI/ML API', enabled: false, reason: 'check needs a chat request with a confirmed model name' },
  { id: 'perplexity', name: 'Perplexity', enabled: false, reason: 'no free key check; needs a chat request' },
  { id: 'zai', name: 'Z.AI (GLM)', enabled: false, reason: 'no model list endpoint; needs a chat request' },
  { id: 'qwen', name: 'Qwen (Alibaba)', enabled: false, reason: 'regional hosts and possible workspace IDs' },
  { id: 'fireworks', name: 'Fireworks AI', enabled: false, reason: 'model list needs an account ID' },
  { id: 'cerebras', name: 'Cerebras', enabled: false, reason: 'model list is public, so it cannot prove a key' }
];

// Turns an HTTP status into one of: valid, valid-no-credit, invalid, unclear
function classify(status) {
  if (status >= 200 && status < 300) return 'valid';
  if (status === 402 || status === 429) return 'valid-no-credit';
  if (status === 401 || status === 403) return 'invalid';
  return 'unclear';
}

// One check against one provider. Never throws: a network problem is 'unclear'.
async function checkWith(provider, key, fetchFn = fetch) {
  const req = provider.request(key);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(req.url, { method: req.method, headers: { 'User-Agent': 'mega-bot (discord.js)', ...req.headers }, signal: controller.signal });
    return { provider: provider.id, name: provider.name, result: classify(res.status), status: res.status };
  } catch (error) {
    return { provider: provider.id, name: provider.name, result: 'unclear', status: null, error: error.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

// Tries every enabled provider in order. Stops at the first provider that accepts the key.
async function verifyKey(key, fetchFn = fetch) {
  const attempts = [];
  for (const provider of PROVIDERS.filter(p => p.enabled)) {
    const attempt = await checkWith(provider, key, fetchFn);
    attempts.push(attempt);
    if (attempt.result === 'valid' || attempt.result === 'valid-no-credit') {
      return { accepted: true, provider: attempt.name, providerId: attempt.provider, creditEmpty: attempt.result === 'valid-no-credit', attempts };
    }
  }
  const allRejected = attempts.length > 0 && attempts.every(a => a.result === 'invalid');
  return { accepted: false, reason: allRejected ? 'rejected' : 'unclear', attempts };
}

module.exports = { PROVIDERS, classify, checkWith, verifyKey };
