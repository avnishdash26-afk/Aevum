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
const MAX_INPUT = 4000;
const MAX_SUMMARY = 500;

const cooldowns = new Map();

const SYSTEM = 'You write a TL;DR. Reply with exactly one plain sentence of at most 25 words that says what the text is about and its main point. ' +
  'No bullets, no preamble, no quotes. Do not add opinions. If the text is only a link, say that the bot cannot open links and name the link.';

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

// Uses the typed text, or the replied message when no text is typed
function parseInput(args, replied) {
  const typed = args.join(' ').trim();
  if (typed) return { text: typed, source: 'your text' };
  if (replied?.content) return { text: replied.content, source: 'replied message' };
  return null;
}

module.exports = {
  name: 'tldr',
  aliases: [],
  parseInput,
  async execute(message, args, client) {
    const replied = message.reference?.messageId
      ? await message.channel.messages.fetch(message.reference.messageId).catch(() => null)
      : null;

    const input = parseInput(args, replied);
    const request = args.join(' ').trim();
    const run = newAiRun(client, message, `${config.prefix}tldr ${request}`.trim(), input ? input.text : request);

    if (!input) {
      await failAiRun('TLDR', run, 'input', 'No text given');
      return message.reply({
        components: [panel(
          `- ${EMOJIS.dev} **TL;DR usage**\n` +
          `> \`${config.prefix}tldr <text>\` — a one-line summary of the text you type\n` +
          `> Reply to a long message with \`${config.prefix}tldr\` to summarise that message.\n` +
          `> The bot cannot open links, so it can only summarise the text around them.`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    const problem = inputProblem(input.text);
    if (problem) {
      await failAiRun('TLDR', run, 'input', problem);
      return message.reply({ components: [errorPanel('Nothing to summarise', problem)], flags: V2, allowedMentions: { parse: [] } });
    }

    if (input.text.length > MAX_INPUT) {
      await failAiRun('TLDR', run, 'input', `Text too long (${input.text.length} characters)`);
      return message.reply({ components: [errorPanel('Too long', `Keep the text under ${MAX_INPUT} characters.`)], flags: V2, allowedMentions: { parse: [] } });
    }

    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      await failAiRun('TLDR', run, 'cooldown', 'Request sent too quickly');
      return message.reply({ components: [errorPanel('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: { parse: [] } });
    }
    cooldowns.set(message.author.id, Date.now());

    run.rawRequest = input.text;
    run.hadContext = input.source === 'replied message';

    const loading = await message.reply({
      components: [panel(`- ${EMOJIS.clock} **Summarising…**`)],
      flags: V2, allowedMentions: { parse: [] }
    });

    const aiStart = Date.now();
    let result;
    try {
      result = await withTimeout(
        askAI([
          { role: 'system', content: SYSTEM },
          { role: 'user', content: input.text }
        ], run.stats),
        TIMEOUT_MS
      );
    } catch (error) {
      run.aiMs = Date.now() - aiStart;
      const timedOut = error.message === 'timeout';
      await failAiRun('TLDR', run, timedOut ? 'timeout' : 'ai', timedOut ? `No answer within ${TIMEOUT_MS / 1000} seconds` : error.message);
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
      await failAiRun('TLDR', run, 'ai', 'No AI key could answer');
      await loading.edit({ components: [errorPanel('No answer right now', 'No AI key could answer. Try again later.')], flags: V2 }).catch(() => {});
      return;
    }

    // One line only, however the AI formats it
    const summary = clip(result.text.trim().split('\n').find(line => line.trim()) || result.text.trim(), MAX_SUMMARY);
    run.provider = result.provider;
    run.model = result.model;
    run.responseText = summary;
    run.limits = result.limits || null;

    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`- ${EMOJIS.dev} **TL;DR**\n-# From ${input.source}`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`> ${summary}`));

    await loading.edit({ components: [card], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

    run.ok = true;
    run.stage = 'answered';
    await logAiRun('TLDR', run);
  }
};
module.exports.execute = guard('TLDR', module.exports.execute);
