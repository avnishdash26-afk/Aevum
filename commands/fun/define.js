const { ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MessageFlags } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { askAI } = require('../../utils/aiKeyPool');
const { newAiRun, failAiRun, logAiRun, inputProblem, guard } = require('../../utils/aiLog');

const V2 = MessageFlags.IsComponentsV2;
const MAX_TERM = 60;
const MAX_ANSWER = 1200;

const SYSTEM_PROMPT =
  'You are a dictionary and slang-expansion assistant for a Discord bot. When given a word or phrase, respond concisely:\n' +
  "- If it's a standard word: give a brief, clear definition (1-2 sentences).\n" +
  "- If it's an abbreviation, acronym, or modern internet/chat slang (e.g. brb, idk, fr, ngl, istg, smh, lol, wyd, hmu): give its full expanded form first, then briefly explain what it means and how it's used.\n" +
  "- If it could be both a real word and slang, briefly cover both meanings.\n" +
  'Keep the entire response under 80 words. Do not add headers, extra commentary, or repeat the question back.';

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorPanel = (reason, detail) =>
  panel(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

// Keeps the term from breaking the title's formatting
const escapeMd = text => String(text).replace(/([\\*_~|`>#\[\]])/g, '\\$1');

module.exports = {
  name: 'define',
  aliases: [],
  async execute(message, args, client) {
    const term = args.join(' ').replace(/\s+/g, ' ').trim();
    const run = newAiRun(client, message, `${config.prefix}define ${term}`.trim(), term);

    if (!term) {
      await failAiRun('DEFINE', run, 'input', 'No term given');
      return message.reply({
        components: [panel(
          `- ${EMOJIS.chat} **Define usage**\n` +
          `> \`${config.prefix}define <word or phrase>\`\n` +
          `> Works for normal words and for slang such as \`brb\`, \`ngl\` or \`istg\`.`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    const problem = inputProblem(term);
    if (problem) {
      await failAiRun('DEFINE', run, 'input', problem);
      return message.reply({ components: [errorPanel('Nothing to define', problem)], flags: V2, allowedMentions: { parse: [] } });
    }

    if (term.length > MAX_TERM) {
      await failAiRun('DEFINE', run, 'input', `Term too long (${term.length} characters)`);
      return message.reply({
        components: [errorPanel('Too long', `Keep it under ${MAX_TERM} characters.`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    const loading = await message.reply({
      components: [panel(`- ${EMOJIS.clock} **Looking up "${escapeMd(term)}"…**`)],
      flags: V2, allowedMentions: { parse: [] }
    });

    // Contributed keys first, then the owner's keys
    const aiStart = Date.now();
    const result = await askAI([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: term }
    ], run.stats).catch(() => null);
    run.aiMs = Date.now() - aiStart;

    if (!result || !result.text || !result.text.trim()) {
      await failAiRun('DEFINE', run, 'ai', 'No AI key could answer');
      await loading.edit({
        components: [errorPanel('No answer right now', 'No AI key could answer. Try again later.')],
        flags: V2
      }).catch(() => {});
      return;
    }

    const answer = result.text.trim().slice(0, MAX_ANSWER);
    run.provider = result.provider;
    run.model = result.model;
    run.responseText = answer;
    run.limits = result.limits || null;

    const requester = message.member?.displayName || message.author.username;
    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- ${EMOJIS.chat} **${escapeMd(term)}**\n-# Definition`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `**Meaning**\n> ${answer.split('\n').join('\n> ')}`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `-# Asked by ${escapeMd(requester)} · <t:${Math.floor(Date.now() / 1000)}:R>`));

    await loading.edit({ components: [card], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

    run.ok = true;
    run.stage = 'answered';
    await logAiRun('DEFINE', run);
  },
};
module.exports.execute = guard('DEFINE', module.exports.execute);
