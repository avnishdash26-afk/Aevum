'use strict';
const crypto = require('crypto');
const { ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { askAI } = require('../../utils/aiKeyPool');
const { logAiRun, inputProblem, guard } = require('../../utils/aiLog');

const V2 = MessageFlags.IsComponentsV2;
const TIMEOUT_MS = 20000;      // the AI must answer within 20 seconds
const COOLDOWN_MS = 5000;
const MAX_INPUT = 6000;        // longest text sent to the AI, in characters
const MAX_COUNT = 50;          // most messages that can be summarised at once
const DEFAULT_COUNT = 20;
const MAX_SUMMARY = 3500;

const cooldowns = new Map();

const SYSTEM = 'You summarise text or a chat for someone who did not read it. ' +
  'Reply in under 150 words: one short line saying what it is about, then bullets with the key points, in order. ' +
  'Do not invent facts or add opinions. No code.';

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorPanel = (reason, detail) =>
  panel(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

// Rejects if the promise does not settle within ms
const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timeout')), ms);
  promise.then(
    value => { clearTimeout(timer); resolve(value); },
    error => { clearTimeout(timer); reject(error); }
  );
});

const clip = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

// Works out what to summarise: a count of recent messages, a replied message, or typed text
function pickSource(args, replied) {
  const first = args[0];
  if (first !== undefined && /^\d+$/.test(first)) {
    const count = Math.min(Math.max(parseInt(first, 10), 1), MAX_COUNT);
    return { mode: 'count', count };
  }
  if (replied?.content && args.length === 0) return { mode: 'reply' };
  return { mode: 'text', text: args.join(' ').trim() };
}

// Turns recent messages into "name: text" lines, oldest first, keeping the newest if too long
function transcriptOf(messages) {
  const lines = messages
    .filter(m => !m.author.bot && m.content && m.content.trim())
    .reverse()
    .map(m => `${m.member?.displayName || m.author.username}: ${m.content.trim()}`);
  let text = lines.join('\n');
  if (text.length > MAX_INPUT) text = text.slice(text.length - MAX_INPUT);
  return text;
}

function newRun(client, message, command, request) {
  return {
    client,
    message,
    logId: crypto.randomBytes(3).toString('hex'),
    startedAt: Date.now(),
    command,
    rawRequest: request,
    enhance: false,
    enhanceFailed: false,
    enhancedPrompt: null,
    fileMode: false,
    requestedFile: null,
    hadContext: false,
    threadRound: 1,
    stats: { tokens: { prompt: 0, completion: 0, total: 0, reported: false }, attempts: [] },
    ok: false,
    stage: null,
    error: null,
    provider: null,
    model: null,
    responseText: null,
    files: [],
    outputFiles: [],
    fileSizes: [],
    aiMs: null
  };
}

module.exports = {
  name: 'summarize',
  aliases: ['summarise'],
  pickSource,
  transcriptOf,
  async execute(message, args, client) {
    const replied = message.reference?.messageId
      ? await message.channel.messages.fetch(message.reference.messageId).catch(() => null)
      : null;

    const source = pickSource(args, replied);

    if (source.mode === 'text' && !source.text) {
      return message.reply({
        components: [panel(
          `- ${EMOJIS.dev} **Summarise usage**\n` +
          `> \`${config.prefix}summarize 20\` — the last 20 messages in this channel (up to ${MAX_COUNT})\n` +
          `> Reply to a message with \`${config.prefix}summarize\` — summarise that message\n` +
          `> \`${config.prefix}summarize <text>\` — summarise the text you type`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    const run = newRun(client, message, `${config.prefix}summarize ${args.join(' ')}`.trim(), args.join(' '));
    const fail = (stage, error) => {
      run.ok = false;
      run.stage = stage;
      run.error = error;
      return logAiRun('SUMMARIZE', run);
    };

    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      await fail('cooldown', 'Request sent too quickly');
      return message.reply({ components: [errorPanel('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: { parse: [] } });
    }
    cooldowns.set(message.author.id, Date.now());

    // Gather the text to summarise
    let text = '';
    let sourceLabel = '';
    try {
      if (source.mode === 'count') {
        const fetched = await message.channel.messages.fetch({ limit: Math.min(source.count + 1, 100), before: message.id });
        text = transcriptOf([...fetched.values()].slice(0, source.count));
        sourceLabel = `last ${source.count} messages`;
        run.hadContext = true;
      } else if (source.mode === 'reply') {
        text = replied.content.slice(0, MAX_INPUT);
        sourceLabel = 'replied message';
        run.hadContext = true;
      } else {
        text = source.text.slice(0, MAX_INPUT);
        sourceLabel = 'your text';
      }
    } catch (error) {
      await fail('input', `Could not read messages: ${error.message}`);
      return message.reply({ components: [errorPanel('Could not read the messages', 'Check that the bot can read message history here.')], flags: V2, allowedMentions: { parse: [] } });
    }

    const problem = inputProblem(text);
    if (problem) {
      await fail('input', problem);
      return message.reply({ components: [errorPanel('Nothing to summarise', problem)], flags: V2, allowedMentions: { parse: [] } });
    }

    if (!text.trim()) {
      await fail('input', 'Nothing to summarise');
      return message.reply({ components: [errorPanel('Nothing to summarise', 'Those messages have no text in them.')], flags: V2, allowedMentions: { parse: [] } });
    }

    run.rawRequest = text;
    const loading = await message.reply({
      components: [panel(`- ${EMOJIS.clock} **Summarising…**`)],
      flags: V2, allowedMentions: { parse: [] }
    });

    const aiStart = Date.now();
    let result;
    try {
      result = await withTimeout(
        askAI([{ role: 'system', content: SYSTEM }, { role: 'user', content: text }], run.stats),
        TIMEOUT_MS
      );
    } catch (error) {
      run.aiMs = Date.now() - aiStart;
      const timedOut = error.message === 'timeout';
      await fail(timedOut ? 'timeout' : 'ai', timedOut ? `No answer within ${TIMEOUT_MS / 1000} seconds` : error.message);
      await loading.edit({
        components: [errorPanel(
          timedOut ? 'Took too long' : 'No answer right now',
          timedOut ? `The AI did not answer within ${TIMEOUT_MS / 1000} seconds. Try again.` : 'No AI key could answer. Try again later.')],
        flags: V2
      }).catch(() => {});
      return;
    }
    run.aiMs = Date.now() - aiStart;

    if (!result || !result.text || !result.text.trim()) {
      await fail('ai', 'No AI key could answer');
      await loading.edit({ components: [errorPanel('No answer right now', 'No AI key could answer. Try again later.')], flags: V2 }).catch(() => {});
      return;
    }

    run.provider = result.provider;
    run.model = result.model;
    run.responseText = result.text.trim();
    run.limits = result.limits || null;

    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`- ${EMOJIS.dev} **Summary**\n-# From ${sourceLabel}`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(clip(result.text.trim(), MAX_SUMMARY)));

    await loading.edit({ components: [card], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

    run.ok = true;
    run.stage = 'answered';
    await logAiRun('SUMMARIZE', run);
  }
};
module.exports.execute = guard('SUMMARIZE', module.exports.execute);
