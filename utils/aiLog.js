'use strict';
// One log channel per AI command, set in .env. Every run is logged with the user, the request, the tokens used
// and left, the time taken, the provider and any errors. The response is attached as a text file.
const crypto = require('crypto');
const { AttachmentBuilder, ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const EMOJIS = require('./emojis');
const config = require('../config');

const V2 = MessageFlags.IsComponentsV2;

const CHANNEL_VARS = {
  AI: 'AI_LOG_AI_CHANNEL_ID',
  DEFINE: 'AI_LOG_DEFINE_CHANNEL_ID',
  INSTANTCODE: 'AI_LOG_INSTANTCODE_CHANNEL_ID',
  MATHSOLVE: 'AI_LOG_MATHSOLVE_CHANNEL_ID',
  SUMMARIZE: 'AI_LOG_SUMMARIZE_CHANNEL_ID',
  TRANSLATE: 'AI_LOG_TRANSLATE_CHANNEL_ID',
  EXPLAIN: 'AI_LOG_EXPLAIN_CHANNEL_ID',
  TLDR: 'AI_LOG_TLDR_CHANNEL_ID'
};

const TITLES = {
  AI: 'AI chat', DEFINE: 'Define', INSTANTCODE: 'Instant code', MATHSOLVE: 'Maths solve',
  SUMMARIZE: 'Summarize', TRANSLATE: 'Translate', EXPLAIN: 'Explain', TLDR: 'TL;DR'
};

const clip = (text, max) => {
  const s = String(text ?? '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
};
const text = content => new TextDisplayBuilder().setContent(content);

function newAiRun(client, message, command, request) {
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
    limits: null,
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

// Records a run that stopped before or during the AI call, then logs it
function failAiRun(key, run, stage, error) {
  run.ok = false;
  run.stage = stage;
  run.error = error;
  return logAiRun(key, run);
}

const tokensText = stats => {
  const t = stats?.tokens;
  return t?.reported ? `used ${t.total} (prompt ${t.prompt} · completion ${t.completion})` : 'used: not reported by the provider';
};

const leftText = limits => {
  if (!limits || (!limits.remaining && !limits.limit)) return 'left: not reported by the provider';
  const reset = limits.reset ? `, resets in ${limits.reset}` : '';
  return `left: ${limits.remaining ?? '?'} of ${limits.limit ?? '?'}${reset}`;
};

async function logAiRun(key, run) {
  const channelId = process.env[CHANNEL_VARS[key]];
  if (!channelId || !run.client || !run.message) return;

  try {
    const channel = await run.client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased()) throw new Error(`${CHANNEL_VARS[key]} is not a text channel`);

    const msg = run.message;
    const took = ((Date.now() - run.startedAt) / 1000).toFixed(2);
    const attempts = (run.stats?.attempts || []).map(a => `${a.provider}: ${a.outcome}`);
    const status = run.ok ? `${EMOJIS.tick} answered` : `${EMOJIS.cross} ${run.stage || 'error'}`;
    const preview = run.responseText ? run.responseText.split('\n').find(line => line.trim()) || '' : '';

    const card = new ContainerBuilder()
      .setAccentColor(run.ok ? 0x57F287 : 0xED4245)
      .addTextDisplayComponents(text(
        `- ${EMOJIS.dev} **${TITLES[key]} run** · ${status}\n` +
        `-# Log \`${run.logId}\` · <t:${Math.floor(run.startedAt / 1000)}:F>`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(text(
        `**User:** <@${msg.author.id}> · ${msg.author.tag || msg.author.username} · \`${msg.author.id}\`\n` +
        `**Server:** ${msg.guild?.name || 'DM'} · \`${msg.guild?.id || '-'}\`\n` +
        `**Channel:** <#${msg.channel.id}> · [jump](${msg.url})\n` +
        `**Message ID:** \`${msg.id}\` · **Sent:** <t:${Math.floor(msg.createdTimestamp / 1000)}:F>`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(text(
        `**Request** (${run.rawRequest ? run.rawRequest.length : 0} chars)\n` +
        `> Command: \`${clip(run.command, 300)}\`\n` +
        `> Asked: ${clip(run.rawRequest || '', 700)}\n` +
        `> Reply context: ${run.hadContext ? 'yes' : 'no'}${run.threadRound > 1 ? ` · Round: ${run.threadRound}` : ''}`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(text(
        `**AI**\n` +
        `> Provider: ${run.provider || 'none'}\n` +
        `> Model: ${run.model || 'n/a'}\n` +
        `> Tokens: ${tokensText(run.stats)} · ${leftText(run.limits)}\n` +
        `> AI time: ${run.aiMs != null ? (run.aiMs / 1000).toFixed(2) + 's' : 'n/a'} · Total time: ${took}s`));

    if (attempts.length) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(text(`**Attempts**\n${attempts.map(a => `> ${clip(a, 160)}`).join('\n')}`));
    }
    if (run.error) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(text(`**Error**\n> ${clip(run.error, 500)}`));
    }
    if (run.responseText) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(text(`**Response preview**\n> ${clip(preview, 300)}`));
    }

    const files = run.responseText
      ? [new AttachmentBuilder(Buffer.from(run.responseText, 'utf8'), { name: `${key.toLowerCase()}-${run.logId}.txt` })]
      : [];

    await channel.send({ components: [card], files, flags: V2, allowedMentions: { parse: [] } });
  } catch (error) {
    console.error(`❌ ${TITLES[key]} log failed:`, error.message);
  }
}

// Returns a reason when the text cannot be answered, or null when it can
function inputProblem(text, { allowLinkOnly = false } = {}) {
  const t = String(text || '').trim();
  if (!/[\p{L}\p{N}]/u.test(t)) return 'It has no words or numbers to work with.';
  if (!allowLinkOnly && /^(https?:\/\/|www\.)\S+$/i.test(t)) return 'It is only a link. The bot cannot open links, so send the text itself.';
  return null;
}

// Wraps a command so an unexpected error is logged to its own channel and the user sees a clear message
function guard(key, execute) {
  return async function guarded(message, args, client) {
    try {
      return await execute.call(this, message, args, client);
    } catch (error) {
      console.error(`❌ ${TITLES[key]} failed unexpectedly:`, error);
      const run = newAiRun(client, message, `${config.prefix}${key.toLowerCase()} ${args.join(' ')}`.trim(), args.join(' '));
      await failAiRun(key, run, 'unexpected', error.message || String(error));
      await message.reply({
        components: [new ContainerBuilder()
          .setAccentColor(0xED4245)
          .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `${EMOJIS.cross} | Something went wrong\n> Please try again. The details are in the log channel.`))],
        flags: V2,
        allowedMentions: { parse: [] }
      }).catch(() => {});
    }
  };
}

module.exports = { newAiRun, failAiRun, logAiRun, inputProblem, guard };
