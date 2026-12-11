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
const MAX_PROBLEM = 500;
const MAX_STEPS = 2800;

const cooldowns = new Map();

const SYSTEM = `You are a patient maths tutor. Solve the problem step by step for a student.
Rules:
- Number each step on its own line, and show the working.
- Use plain text maths, such as x^2, sqrt(16), pi and 1/2.
- Put the final result on the last line, starting with "Answer:".
- If the problem is unclear or missing information, say what is missing instead of guessing.
- Keep the whole answer under 250 words. No code.`;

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

// Splits the AI reply into the working and the final "Answer:" line
function splitAnswer(text) {
  const lines = text.trim().split('\n');
  const index = lines.findIndex(line => /^\s*answer\s*:/i.test(line));
  if (index === -1) return { steps: text.trim(), answer: null };
  const answer = lines[index].replace(/^\s*answer\s*:\s*/i, '').trim() || null;
  return { steps: lines.slice(0, index).join('\n').trim(), answer };
}

function newRun(client, message, problem) {
  return {
    client,
    message,
    logId: crypto.randomBytes(3).toString('hex'),
    startedAt: Date.now(),
    command: `${config.prefix}mathsolve ${problem}`.trim(),
    rawRequest: problem,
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
  name: 'mathsolve',
  aliases: [],
  splitAnswer,
  async execute(message, args, client) {
    const problem = args.join(' ').trim();

    if (!problem) {
      return message.reply({
        components: [panel(
          `- ${EMOJIS.maths} **Maths solve usage**\n` +
          `> \`${config.prefix}mathsolve <problem>\` — e.g. \`${config.prefix}mathsolve solve 2x + 6 = 14\`\n` +
          `> Gives a step-by-step solution. For quick calculations use \`${config.prefix}math\`.`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    const run = newRun(client, message, problem);
    const fail = (stage, error) => {
      run.ok = false;
      run.stage = stage;
      run.error = error;
      return logAiRun('MATHSOLVE', run);
    };

    const issue = inputProblem(problem, { allowLinkOnly: true });
    if (issue) {
      await fail('input', issue);
      return message.reply({ components: [errorPanel('Nothing to solve', issue)], flags: V2, allowedMentions: { parse: [] } });
    }

    if (problem.length > MAX_PROBLEM) {
      await fail('input', `Problem too long (${problem.length} characters)`);
      return message.reply({ components: [errorPanel('Too long', `Keep it under ${MAX_PROBLEM} characters.`)], flags: V2, allowedMentions: { parse: [] } });
    }

    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      await fail('cooldown', 'Request sent too quickly');
      return message.reply({ components: [errorPanel('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: { parse: [] } });
    }
    cooldowns.set(message.author.id, Date.now());

    const loading = await message.reply({
      components: [panel(`- ${EMOJIS.clock} **Solving…**`)],
      flags: V2, allowedMentions: { parse: [] }
    });

    const aiStart = Date.now();
    let result;
    try {
      result = await withTimeout(
        askAI([{ role: 'system', content: SYSTEM }, { role: 'user', content: problem }], run.stats),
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

    const { steps, answer } = splitAnswer(result.text);
    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- ${EMOJIS.maths} **Maths solution**\n> ${clip(problem, 200)}`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(clip(steps || result.text.trim(), MAX_STEPS)));

    if (answer) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Answer:** ${clip(answer, 300)}`));
    }

    await loading.edit({ components: [card], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

    run.ok = true;
    run.stage = 'answered';
    await logAiRun('MATHSOLVE', run);
  }
};
module.exports.execute = guard('MATHSOLVE', module.exports.execute);
