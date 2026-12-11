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
const MAX_TEXT = 2000;
const MAX_LANGUAGE = 40;
const MAX_TRANSLATION = 3500;

const cooldowns = new Map();

const SYSTEM = 'You are a translator. Translate the user\'s text into the language they name. ' +
  'Reply with only the translation: no preamble, no notes, no quotes. ' +
  'Keep names, numbers, emojis, links, code and Discord mentions unchanged.';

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

// "!translate french hello there" -> { language: 'french', text: 'hello there' }
// A reply with only the language translates the replied message
function parseInput(args, replied) {
  const language = (args[0] || '').trim();
  const rest = args.slice(1).join(' ').trim();
  if (!language) return null;
  if (rest) return { language, text: rest, source: 'your text' };
  if (replied?.content) return { language, text: replied.content, source: 'replied message' };
  return { language, text: '', source: '' };
}

module.exports = {
  name: 'translate',
  aliases: [],
  parseInput,
  async execute(message, args, client) {
    const replied = message.reference?.messageId
      ? await message.channel.messages.fetch(message.reference.messageId).catch(() => null)
      : null;

    const input = parseInput(args, replied);
    const request = args.join(' ').trim();
    const run = newAiRun(client, message, `${config.prefix}translate ${request}`.trim(), input ? input.text : request);

    if (!input || !input.text) {
      if (!input) {
        await failAiRun('TRANSLATE', run, 'input', 'No language given');
      }
      return message.reply({
        components: [panel(
          `- ${EMOJIS.dev} **Translate usage**\n` +
          `> \`${config.prefix}translate <language> <text>\` — e.g. \`${config.prefix}translate french hello, how are you?\`\n` +
          `> Reply to a message with \`${config.prefix}translate <language>\` to translate that message.`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    if (input.language.length > MAX_LANGUAGE) {
      await failAiRun('TRANSLATE', run, 'input', 'Language name too long');
      return message.reply({ components: [errorPanel('Unknown language', 'Use a language name such as french, spanish or japanese.')], flags: V2, allowedMentions: { parse: [] } });
    }

    const problem = inputProblem(input.text);
    if (problem) {
      await failAiRun('TRANSLATE', run, 'input', problem);
      return message.reply({ components: [errorPanel('Nothing to translate', problem)], flags: V2, allowedMentions: { parse: [] } });
    }

    if (input.text.length > MAX_TEXT) {
      await failAiRun('TRANSLATE', run, 'input', `Text too long (${input.text.length} characters)`);
      return message.reply({ components: [errorPanel('Too long', `Keep the text under ${MAX_TEXT} characters.`)], flags: V2, allowedMentions: { parse: [] } });
    }

    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      await failAiRun('TRANSLATE', run, 'cooldown', 'Request sent too quickly');
      return message.reply({ components: [errorPanel('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: { parse: [] } });
    }
    cooldowns.set(message.author.id, Date.now());

    run.rawRequest = input.text;
    run.hadContext = input.source === 'replied message';

    const loading = await message.reply({
      components: [panel(`- ${EMOJIS.clock} **Translating into ${input.language}…**`)],
      flags: V2, allowedMentions: { parse: [] }
    });

    const aiStart = Date.now();
    let result;
    try {
      result = await withTimeout(
        askAI([
          { role: 'system', content: `${SYSTEM} Target language: ${input.language}.` },
          { role: 'user', content: input.text }
        ], run.stats),
        TIMEOUT_MS
      );
    } catch (error) {
      run.aiMs = Date.now() - aiStart;
      const timedOut = error.message === 'timeout';
      await failAiRun('TRANSLATE', run, timedOut ? 'timeout' : 'ai', timedOut ? `No answer within ${TIMEOUT_MS / 1000} seconds` : error.message);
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
      await failAiRun('TRANSLATE', run, 'ai', 'No AI key could answer');
      await loading.edit({ components: [errorPanel('No answer right now', 'No AI key could answer. Try again later.')], flags: V2 }).catch(() => {});
      return;
    }

    const translation = result.text.trim();
    run.provider = result.provider;
    run.model = result.model;
    run.responseText = translation;
    run.limits = result.limits || null;

    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- ${EMOJIS.dev} **Translation** · ${escapeMd(input.language)}\n-# From ${input.source}`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(clip(translation, MAX_TRANSLATION)));

    await loading.edit({ components: [card], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

    run.ok = true;
    run.stage = 'answered';
    await logAiRun('TRANSLATE', run);
  }
};

// Keeps the language name from breaking the title's formatting
function escapeMd(text) {
  return String(text).replace(/([\\*_~|`>#\[\]])/g, '\\$1');
}
module.exports.execute = guard('TRANSLATE', module.exports.execute);
