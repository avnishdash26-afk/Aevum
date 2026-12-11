'use strict';
// !mathx: the maths command. Calculations run in their own thread. If one takes a while, a pending card is shown
// first, and it is replaced with the answer when it is ready. Graphs are drawn as pictures.
//   !mathx 2+3*4                      !mathx x=2, y=3 | x^2 + y        !mathx simplify (x^2-1)/(x-1)
//   !mathx solve x^2 - 5x + 6 = 0     !mathx integrate 3x^2 - 2x       !mathx graph y = sin(x) from -6 to 6
//   !mathx factor 600851475143        !mathx eigen [[2,1],[1,2]]        !mathx x^2 - 4 >= 0
const path = require('path');
const { Worker } = require('worker_threads');
const { AttachmentBuilder, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags } = require('discord.js');
const { parseInput } = require('../../utils/mathx/input');
const { evaluate } = require('../../utils/mathx/evaluator');

const MAX_INPUT = 300;        // characters
const COOLDOWN_MS = 3000;     // per user
const PENDING_AFTER_MS = 1500;
const WORK_LIMIT_MS = 30000;  // a calculation that runs longer than this is stopped
const lastUse = new Map();

// Runs one input in a separate thread. Resolves with the result, or a message if it had to be stopped.
function runInWorker(body, vars) {
  return new Promise(resolve => {
    const plain = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, { re: v.re, im: v.im }]));
    const worker = new Worker(path.join(__dirname, '../../utils/mathx/worker.js'), { workerData: { body, vars: plain } });
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ ok: false, error: `this calculation took longer than ${WORK_LIMIT_MS / 1000} seconds, so it was stopped` });
    }, WORK_LIMIT_MS);
    worker.once('message', message => { clearTimeout(timer); worker.terminate(); resolve(message); });
    worker.once('error', error => { clearTimeout(timer); resolve({ ok: false, error: error.message }); });
  });
}

// The card for an answer, or for a calculation still running.
function card(source, { result = null, givenLines = [], pending = false, picture = false }) {
  const c = new ContainerBuilder().setAccentColor(pending ? 0xFEE75C : 0x5865F2);
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent('**mathx**'));
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`\`\`\`\n${source}\n\`\`\``));
  if (givenLines.length) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Given:** ${givenLines.join(', ')}`));
  c.addSeparatorComponents(new SeparatorBuilder());
  if (pending) {
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent('**Working on it…** big numbers and long calculations can take a little while.'));
    return c;
  }
  if (result && result.ok) {
    if (picture) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://graph.png')));
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Result:**\n${result.text}`));
  } else {
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Could not work this out:** ${result ? result.error : 'no answer'}`));
  }
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    '-# Whole numbers and fractions are exact. Other results are numerical, to about 8 to 10 digits. Values given here apply to this command only.'
  ));
  return c;
}

module.exports = {
  name: 'mathx',
  aliases: [],
  category: 'Utility',
  description: 'Calculates, simplifies, solves, integrates, factors, graphs and more. Values before a | apply to that command only.',
  usage: '[x=2, y=3 |] <formula | simplify | solve | integrate | graph | factor | stats | eigen | inverse | …>',
  async execute(message) {
    const raw = message.content.replace(/^\S+\s*/, '').trim();
    if (!raw) {
      return message.reply({
        content: 'Give a formula, for example `!mathx 2+3*4`, `!mathx solve x^2 - 5x + 6 = 0`, `!mathx integrate 3x^2 - 2x` or `!mathx graph y = sin(x)`.',
        allowedMentions: { parse: [] }
      });
    }
    if (raw.length > MAX_INPUT) return message.reply({ content: `The input is too long. The limit is ${MAX_INPUT} characters.`, allowedMentions: { parse: [] } });
    const wait = (lastUse.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) return message.reply({ content: `Please wait ${Math.ceil(wait / 1000)} second(s).`, allowedMentions: { parse: [] } });
    lastUse.set(message.author.id, Date.now());

    let parsed;
    try {
      parsed = parseInput(raw);
    } catch (error) {
      return message.reply({ content: error.message, allowedMentions: { parse: [] } });
    }
    const vars = {};
    const givenLines = [];
    for (const { name, valueText } of parsed.given) {
      const r = evaluate(valueText);
      if (!r.ok) return message.reply({ content: `The value of ${name} could not be worked out: ${r.error}`, allowedMentions: { parse: [] } });
      if (!(typeof r.value === 'object' && r.value !== null && 're' in r.value)) {
        return message.reply({ content: `The value of ${name} must be a number.`, allowedMentions: { parse: [] } });
      }
      vars[name] = r.value;
      givenLines.push(`${name} = ${r.text}`);
    }

    // The pending card appears only if the answer takes a while.
    let pendingP = null;
    const pendingTimer = setTimeout(() => {
      pendingP = message.reply({ components: [card(raw, { pending: true, givenLines })], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => null);
    }, PENDING_AFTER_MS);

    const result = await runInWorker(parsed.body, vars);
    clearTimeout(pendingTimer);

    // A graph is drawn here, as a picture.
    let files = [];
    let picture = false;
    let finalResult = result;
    if (result.ok && result.graph) {
      try {
        const { svgForSpec, renderPng } = require('../../utils/mathx/graph');
        const png = await renderPng(svgForSpec(result.graph));
        files = [new AttachmentBuilder(png, { name: 'graph.png' })];
        picture = true;
      } catch (error) {
        finalResult = { ok: false, error: error.message };
      }
    }

    const finalCard = card(raw, { result: finalResult, givenLines, picture });
    const payload = { components: [finalCard], files, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
    const pending = pendingP ? await pendingP : null;
    if (pending) return pending.edit(payload).catch(() => message.reply(payload));
    return message.reply(payload);
  }
};
