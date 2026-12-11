'use strict';
const crypto = require('crypto');
const { ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { askAI } = require('../../utils/aiKeyPool');
const { newAiRun, failAiRun, logAiRun, inputProblem, guard } = require('../../utils/aiLog');

const V2 = MessageFlags.IsComponentsV2;
const TIMEOUT_MS = 20000;      // the AI must answer within 20 seconds
const COOLDOWN_MS = 5000;
const MAX_TOPIC = 1000;
const MAX_EXPLANATION = 3500;

const cooldowns = new Map();

const SYSTEM = 'You explain topics in plain language for a student who is new to them. ' +
  'Start with a one-sentence summary. Then explain the idea step by step in short paragraphs, ' +
  'and give one simple, concrete example. Use simple words and define any hard term you must use. ' +
  'Keep the whole answer under 300 words. Do not add opinions or questions.';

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

// Escapes Markdown so a topic cannot change the title's formatting
const escapeMd = text => String(text).replace(/([\\*_~|`>#\[\]])/g, '\\$1');

// Uses the typed topic, or the replied message when no topic is typed
function parseInput(args, replied) {
  const typed = args.join(' ').trim();
  if (typed) return { topic: typed, source: 'your request' };
  if (replied?.content) return { topic: replied.content, source: 'replied message' };
  return null;
}

module.exports = {
  name: 'explain',
  aliases: [],
  parseInput,
  async execute(message, args, client) {
    const replied = message.reference?.messageId
      ? await message.channel.messages.fetch(message.reference.messageId).catch(() => null)
      : null;

    const input = parseInput(args, replied);
    const request = args.join(' ').trim();
    const run = newAiRun(client, message, `${config.prefix}explain ${request}`.trim(), input ? input.topic : request);

    if (!input) {
      await failAiRun('EXPLAIN', run, 'input', 'No topic given');
      return message.reply({
        components: [panel(
          `- ${EMOJIS.dev} **Explain usage**\n` +
          `> \`${config.prefix}explain <topic>\` — e.g. \`${config.prefix}explain photosynthesis\`\n` +
          `> Reply to a message with \`${config.prefix}explain\` to explain that message.`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    const problem = inputProblem(input.topic);
    if (problem) {
      await failAiRun('EXPLAIN', run, 'input', problem);
      return message.reply({ components: [errorPanel('Nothing to explain', problem)], flags: V2, allowedMentions: { parse: [] } });
    }

    if (input.topic.length > MAX_TOPIC) {
      await failAiRun('EXPLAIN', run, 'input', `Topic too long (${input.topic.length} characters)`);
      return message.reply({ components: [errorPanel('Too long', `Keep it under ${MAX_TOPIC} characters.`)], flags: V2, allowedMentions: { parse: [] } });
    }

    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      await failAiRun('EXPLAIN', run, 'cooldown', 'Request sent too quickly');
      return message.reply({ components: [errorPanel('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: { parse: [] } });
    }
    cooldowns.set(message.author.id, Date.now());

    run.rawRequest = input.topic;
    run.hadContext = input.source === 'replied message';

    const loading = await message.reply({
      components: [panel(`- ${EMOJIS.clock} **Explaining…**`)],
      flags: V2, allowedMentions: { parse: [] }
    });

    const aiStart = Date.now();
    let result;
    try {
      result = await withTimeout(
        askAI([
          { role: 'system', content: SYSTEM },
          { role: 'user', content: input.topic }
        ], run.stats),
        TIMEOUT_MS
      );
    } catch (error) {
      run.aiMs = Date.now() - aiStart;
      const timedOut = error.message === 'timeout';
      await failAiRun('EXPLAIN', run, timedOut ? 'timeout' : 'ai', timedOut ? `No answer within ${TIMEOUT_MS / 1000} seconds` : error.message);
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
      await failAiRun('EXPLAIN', run, 'ai', 'No AI key could answer');
      await loading.edit({ components: [errorPanel('No answer right now', 'No AI key could answer. Try again later.')], flags: V2 }).catch(() => {});
      return;
    }

    const explanation = result.text.trim();
    run.provider = result.provider;
    run.model = result.model;
    run.responseText = explanation;
    run.limits = result.limits || null;

    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- ${EMOJIS.dev} **${escapeMd(clip(input.topic, 80))}**\n-# Explanation`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(clip(explanation, MAX_EXPLANATION)));

    await loading.edit({ components: [card], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

    run.ok = true;
    run.stage = 'answered';
    await logAiRun('EXPLAIN', run);
  }
};
module.exports.execute = guard('EXPLAIN', module.exports.execute);
