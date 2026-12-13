const config = require('../config');
const { askAI } = require('../utils/aiKeyPool');
const { newAiRun, failAiRun, logAiRun } = require('../utils/aiLog');

const SYSTEM_PROMPT =
  'You are a friendly, casual companion chatting in a Discord server. Talk like a real friend — warm, ' +
  'conversational, and genuine. You can share opinions, feelings, and personal-sounding takes naturally, ' +
  "joke around, and speak informally. Keep responses reasonably concise (a few sentences, not an essay) " +
  "unless the user clearly wants more detail. Don't sound like a formal assistant.";

// In-memory set of message IDs that are AI-originated bot responses.
// Used to detect "is this reply continuing an AI conversation?"
const activeAiMessages = new Set();

function markAiMessage(messageId) {
  activeAiMessages.add(messageId);
}

function isAiMessage(messageId) {
  return activeAiMessages.has(messageId);
}

// Walks backward through the Discord reply chain, rebuilding the
// conversation as an ordered array of { role, content } messages.
async function buildConversationHistory(message) {
  const history = [];
  let current = message;

  while (current.reference?.messageId) {
    const parent = await current.channel.messages.fetch(current.reference.messageId).catch(() => null);
    if (!parent) break;

    if (parent.author.bot) {
      history.unshift({ role: 'assistant', content: parent.content });
    } else {
      let content = parent.content;
      const prefix = `${config.prefix}ai`;
      if (content.toLowerCase().startsWith(`${prefix} `)) {
        content = content.slice(prefix.length + 1).trim();
      } else if (content.toLowerCase() === prefix) {
        content = '';
      }
      history.unshift({ role: 'user', content });
    }

    current = parent;
  }

  return history;
}

function truncateForDiscord(text) {
  const LIMIT = 1900; // safety margin under Discord's 2000-char message cap
  return text.length > LIMIT ? `${text.slice(0, LIMIT)}...` : text;
}

async function sendAiReply(message, text) {
  const sentMessage = await message.reply(truncateForDiscord(text));
  markAiMessage(sentMessage.id);
  return sentMessage;
}

// Called from index.js when a non-command message replies to a tracked AI message
async function handleChainReply(message) {
  const history = await buildConversationHistory(message);
  history.push({ role: 'user', content: message.content });

  const messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...history];

  const run = newAiRun(message.client, message, `(reply chain) ${message.content}`, message.content);
  run.hadContext = true;
  run.threadRound = Math.floor(history.length / 2) + 1;

  // Contributed keys first, then the owner's keys
  const aiStart = Date.now();
  const result = await askAI(messages, run.stats);
  run.aiMs = Date.now() - aiStart;

  if (!result) {
    await failAiRun('AI', run, 'ai', 'No AI key could answer');
    await message.reply('❌ Could not reach any AI provider right now.').catch(() => {});
    return;
  }

  run.provider = result.provider;
  run.model = result.model;
  run.responseText = result.text;
  run.limits = result.limits || null;

  await sendAiReply(message, result.text);

  run.ok = true;
  run.stage = 'answered';
  await logAiRun('AI', run);
}

module.exports = {
  SYSTEM_PROMPT,
  markAiMessage,
  isAiMessage,
  buildConversationHistory,
  handleChainReply,
  sendAiReply,
};
