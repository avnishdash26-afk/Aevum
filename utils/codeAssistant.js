'use strict';
// AI side of !code: prompt enhancing, the answer format, and per-user follow-up threads
const { askAI } = require('./aiKeyPool');

const STYLES = [
  'Glassmorphism', 'Neumorphism', 'Neo-brutalism', 'Minimalism', 'Flat design', 'Material Design 3',
  'Fluent acrylic', 'Claymorphism', 'Soft UI', 'Bento grid', 'Aurora gradient', 'Cyberpunk neon',
  'Synthwave', 'Vaporwave', 'Y2K', 'Retro terminal', 'Hacker terminal', 'Art Deco', 'Swiss international',
  'Editorial magazine', 'Japandi', 'Scandinavian', 'Dark mode elegance', 'Pastel playful', 'Memphis',
  'Organic natural', 'Corporate clean', 'Gradient mesh', 'Isometric', 'Paper texture', 'Pop art comic',
  'Kawaii', 'Gothic', 'Steampunk', 'Cozy cottage', 'Industrial', 'Monochrome', 'Duotone',
  'Hand-drawn sketch', 'Anime inspired', 'Cosmic space', 'Ocean deep', 'Watercolour', 'Tropical', 'Brutal grid'
];

const QUALITY_RULES = `You are an expert senior developer and UI/UX designer working inside a Discord bot.
Rules:
1. Give complete, working code for exactly what the user asked. Never leave placeholders such as TODO or lorem ipsum unless the user asked for placeholder content.
2. Build interfaces to a high visual standard: clear hierarchy, consistent spacing, readable contrast, a responsive layout for phones and desktops, subtle hover and focus states, and smooth transitions. Add small visual details that make the result look finished, but never add features the user did not ask for.
3. If the user did not name a visual style for an interface, choose the single style from the list below that best suits what the request is about, and explain the choice in notes.why_style. If the user named a style, use exactly that style.
4. Choose clear, conventional file names (for example index.html, style.css, script.js, main.py) and explain the naming in notes.why_names.
5. Put everything needed to run the work inside the files. For web work prefer one index.html unless splitting into several files makes it clearer.
6. notes.remaining lists what the user still has to do themselves, such as adding API keys, images or data. notes.setup lists the exact steps to run or install the work.
7. Reply with ONLY one JSON object, with no markdown fences and no text before or after it, in this shape:
{"message":"one or two sentences about what you built","wants_file":false,"files":[{"name":"file name","content":"full file content"}],"notes":{"why_names":"...","why_style":"...","remaining":["..."],"setup":["..."]}}
8. Set wants_file to true only when the user explicitly asks for the answer as a file, an attachment or a download. If the user says no file, not in files, or does not mention files, set it to false.
Styles to choose from: ${STYLES.join(', ')}.`;

const ENHANCE_RULES = `Rewrite the user's request as a clear, detailed brief for a developer.
Keep every requirement the user gave exactly as stated.
Add only layout, UI, UX and visual-quality details and sensible polish.
Do not add new features, pages or behaviour the user did not ask for.
If the request is for an interface and the user named no visual style, choose the single style from this list that best suits the request, and state it in the brief: ${STYLES.join(', ')}.
Reply with the brief only, with no preamble.`;

const SESSION_TTL = 2 * 60 * 60 * 1000;
const MAX_HISTORY = 8;

// Bot message id -> { userId, channelId, history, updatedAt }. Only the owner of a thread can continue it.
const sessions = new Map();

function remember(messageId, session) {
  sessions.set(messageId, { ...session, history: session.history.slice(-MAX_HISTORY), updatedAt: Date.now() });
}

function sessionFor(messageId) {
  const session = sessions.get(messageId);
  if (!session) return null;
  if (Date.now() - session.updatedAt > SESSION_TTL) {
    sessions.delete(messageId);
    return null;
  }
  return session;
}

function forget(messageId) {
  sessions.delete(messageId);
}

async function enhancePrompt(request, stats = null) {
  const answer = await askAI([
    { role: 'system', content: ENHANCE_RULES },
    { role: 'user', content: request }
  ], stats).catch(() => null);
  if (!answer?.text?.trim() && stats) stats.enhanceFailed = true;
  return answer?.text?.trim() || request;
}

// Returns the first complete {...} object in the text, respecting strings, so extra text or braces after it are ignored
function extractObject(text) {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

// Reads the JSON answer. Returns null when the reply is not in the expected shape.
function parseAnswer(text) {
  const json = extractObject(text);
  if (!json) return null;
  try {
    const data = JSON.parse(json);
    if (!data || typeof data !== 'object') return null;
    const list = value => (Array.isArray(value) ? value.map(String).filter(Boolean).slice(0, 8) : []);
    const files = (Array.isArray(data.files) ? data.files : [])
      .filter(f => f && typeof f.name === 'string' && typeof f.content === 'string')
      .slice(0, 10);
    const notes = data.notes || {};
    return {
      message: String(data.message || ''),
      wantsFile: typeof data.wants_file === 'boolean' ? data.wants_file : null,
      files,
      notes: {
        whyNames: String(notes.why_names || ''),
        whyStyle: String(notes.why_style || ''),
        remaining: list(notes.remaining),
        setup: list(notes.setup || data.setup)
      }
    };
  } catch {
    return null;
  }
}

// Sends the conversation to the AI. Returns { provider, raw, parsed } or null.
async function generate(messages, stats = null) {
  const answer = await askAI(messages, stats);
  if (!answer) return null;
  return {
    provider: answer.provider, raw: answer.text, parsed: parseAnswer(answer.text),
    model: answer.model, usage: answer.usage, source: answer.source, finishReason: answer.finishReason || null,
    limits: answer.limits || null
  };
}

module.exports = {
  STYLES, QUALITY_RULES, MAX_HISTORY,
  enhancePrompt, generate, parseAnswer, remember, sessionFor, forget
};
