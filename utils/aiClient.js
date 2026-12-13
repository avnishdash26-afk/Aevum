const OpenAI = require('openai');
const config = require('../config');

// Reads the token limit headers a provider sends back (remaining, limit, reset)
function readLimits(headers) {
  const remaining = headers.get('x-ratelimit-remaining-tokens');
  const limit = headers.get('x-ratelimit-limit-tokens');
  const reset = headers.get('x-ratelimit-reset-tokens');
  return remaining || limit ? { remaining, limit, reset } : null;
}

// Every model on the platform that's explicitly marked free (confirmed from
// the real /v1/models list). The endpoint lists ALL models the platform
// offers — not necessarily what a specific key's plan can access — so we
// try these in sequence until one actually works for this account.
const NARAROUTER_FREE_MODELS = [
  'glm-5.3-free',
  'qwen3.8-flash-free',
  'mimo-v2.5-free',
  'tencent-hy3-free',
  'nemotron-3.5-lightning-free',
  'ling-3.0-flash-fin-free',
  'muse-spark-1.3-contributor-free',
  'deepseek-v4.1-flash-free',
];

// TEMPORARY default order — Avnish hasn't picked a final primary/fallback
// order yet. Ordered so both free-tier providers (NaraRouter, OpenRouter's
// free router) are tried before the genuinely-paid OpenAI, which only gets
// touched as a last resort. Change this array whenever a final decision is
// made; nothing else needs to change.
const PROVIDER_ORDER = ['nararouter', 'openrouter', 'openai'];

function buildClient(provider) {
  if (provider === 'openai' && config.openaiApiKey) {
    return {
      client: new OpenAI({ apiKey: config.openaiApiKey }),
      models: [config.openaiModel],
    };
  }

  if (provider === 'nararouter' && config.nararouterApiKey) {
    // Try the configured model first, then every other known free model as fallback
    const candidates = [config.nararouterModel, ...NARAROUTER_FREE_MODELS.filter(m => m !== config.nararouterModel)];
    return {
      client: new OpenAI({ apiKey: config.nararouterApiKey, baseURL: 'https://router.bynara.id/v1' }),
      models: candidates,
    };
  }

  if (provider === 'openrouter' && config.openrouterApiKey) {
    return {
      client: new OpenAI({ apiKey: config.openrouterApiKey, baseURL: 'https://openrouter.ai/api/v1' }),
      models: [config.openrouterModel],
    };
  }

  return null;
}

// Tries each configured provider in PROVIDER_ORDER, and within each provider
// tries every candidate model in sequence, until one succeeds.
// Returns { text, provider, model, usage } or null if everything failed.
async function getChatCompletion(messages) {
  for (const provider of PROVIDER_ORDER) {
    const setup = buildClient(provider);
    if (!setup) continue; // no API key set for this provider — skip it

    for (const model of setup.models) {
      try {
        const { data: response, response: raw } = await setup.client.chat.completions.create({ model, messages }).withResponse();
        return {
          text: response.choices[0].message.content,
          provider,
          model,
          usage: response.usage || null,
          limits: readLimits(raw.headers),
        };
      } catch (error) {
        console.error(`❌ AI provider "${provider}" model "${model}" failed:`, error.message);
      }
    }
  }

  return null;
}

module.exports = { getChatCompletion };
