'use strict';
const { AttachmentBuilder, ContainerBuilder, FileBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { askAI } = require('../../utils/aiKeyPool');
const { newAiRun, logAiRun, inputProblem, guard } = require('../../utils/aiLog');

const V2 = MessageFlags.IsComponentsV2;
const TIMEOUT_MS = 20000;      // the AI must answer within 20 seconds
const COOLDOWN_MS = 5000;
const MAX_REQUEST = 1500;
const INLINE_LIMIT = 1800;     // longer code is attached as a file

const cooldowns = new Map();

const SYSTEM = 'You are a fast coding assistant. Reply with the complete, working code for the request inside ONE fenced code block, ' +
  'with the language tag. Then at most two short lines of notes after the block. No preamble, no headings, no questions. ' +
  'Keep the code minimal but complete.';

const EXT = { js: 'js', javascript: 'js', ts: 'ts', typescript: 'ts', html: 'html', css: 'css', py: 'py', python: 'py',
  java: 'java', cpp: 'cpp', c: 'c', json: 'json', sql: 'sql', sh: 'sh', bash: 'sh', php: 'php', rb: 'rb', go: 'go', rs: 'rs', rust: 'rs' };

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

// Splits the reply into the first code block and the notes after it
function splitCode(text) {
  const match = text.match(/```([\w+#.-]*)\n([\s\S]*?)```/);
  if (!match) return { lang: '', code: '', notes: text.trim() };
  return {
    lang: match[1].trim().toLowerCase(),
    code: match[2].replace(/\n+$/, ''),
    notes: text.replace(match[0], '').trim()
  };
}

module.exports = {
  name: 'instantcode',
  aliases: [],
  async execute(message, args, client) {
    const request = args.join(' ').trim();

    if (!request) {
      return message.reply({
        components: [panel(
          `- ${EMOJIS.dev} **Instant code usage**\n` +
          `> \`${config.prefix}instantcode <request>\` — the code for your request, quickly\n` +
          `> Short code appears in the message; long code is attached as a file.`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    const run = newAiRun(client, message, `${config.prefix}instantcode ${request}`.trim(), request);
    const fail = (stage, error) => {
      run.ok = false;
      run.stage = stage;
      run.error = error;
      return logAiRun('INSTANTCODE', run);
    };

    const problem = inputProblem(request);
    if (problem) {
      await fail('input', problem);
      return message.reply({ components: [errorPanel('Nothing to code', problem)], flags: V2, allowedMentions: { parse: [] } });
    }

    if (request.length > MAX_REQUEST) {
      await fail('input', `Request too long (${request.length} characters)`);
      return message.reply({ components: [errorPanel('Too long', `Keep it under ${MAX_REQUEST} characters.`)], flags: V2, allowedMentions: { parse: [] } });
    }

    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      await fail('cooldown', 'Request sent too quickly');
      return message.reply({ components: [errorPanel('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: { parse: [] } });
    }
    cooldowns.set(message.author.id, Date.now());

    const loading = await message.reply({
      components: [panel(`- ${EMOJIS.clock} **Writing code…**`)],
      flags: V2, allowedMentions: { parse: [] }
    });

    const aiStart = Date.now();
    let result;
    try {
      result = await withTimeout(
        askAI([{ role: 'system', content: SYSTEM }, { role: 'user', content: request }], run.stats),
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
    run.responseText = result.text;
    run.limits = result.limits || null;

    const { lang, code, notes } = splitCode(result.text);
    if (!code) {
      await fail('format', 'The reply had no code block');
      await loading.edit({
        components: [errorPanel('No code came back', 'Try again, or make the request more specific.')],
        flags: V2
      }).catch(() => {});
      return;
    }

    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- ${EMOJIS.dev} **Instant code**\n> ${clip(request, 120)}`))
      .addSeparatorComponents(new SeparatorBuilder());

    const files = [];
    if (code.length <= INLINE_LIMIT) {
      card.addTextDisplayComponents(new TextDisplayBuilder().setContent(`\`\`\`${lang}\n${code}\n\`\`\``));
    } else {
      const ext = EXT[lang] || 'txt';
      const name = `instant-${run.logId}.${ext}`;
      files.push(new AttachmentBuilder(Buffer.from(code, 'utf8'), { name }));
      card.addFileComponents(new FileBuilder().setURL(`attachment://${name}`));
    }

    if (notes) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`> ${clip(notes, 400).split('\n').join('\n> ')}`));
    }

    await loading.edit({ components: [card], files, attachments: [], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

    run.ok = true;
    run.stage = 'answered';
    await logAiRun('INSTANTCODE', run);
  }
};

module.exports.execute = guard('INSTANTCODE', module.exports.execute);
