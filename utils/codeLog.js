'use strict';
// Sends one !code run to the log channel set in .env as CODE_LOG_CHANNEL_ID
const { AttachmentBuilder, ContainerBuilder, FileBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const EMOJIS = require('./emojis');

const V2 = MessageFlags.IsComponentsV2;
const clip = (text, max) => {
  const s = String(text ?? '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
};
const text = content => new TextDisplayBuilder().setContent(content);

async function logRun(run) {
  const channelId = process.env.CODE_LOG_CHANNEL_ID;
  if (!channelId || !run.client || !run.message) return;

  try {
    const channel = await run.client.channels.fetch(channelId);
    if (!channel || !channel.isTextBased()) throw new Error('CODE_LOG_CHANNEL_ID is not a text channel');

    const msg = run.message;
    const took = ((Date.now() - run.startedAt) / 1000).toFixed(2);
    const t = run.stats?.tokens;
    const tokens = t?.reported
      ? `prompt ${t.prompt} · completion ${t.completion} · total ${t.total}`
      : 'not reported by the provider';
    const lim = run.limits;
    const tokensLeft = !lim || (!lim.remaining && !lim.limit)
      ? 'not reported by the provider'
      : `${lim.remaining ?? '?'} of ${lim.limit ?? '?'}${lim.reset ? `, resets in ${lim.reset}` : ''}`;
    const attempts = (run.stats?.attempts || []).map(a => `${a.provider}: ${a.outcome}`);
    const status = run.ok ? `${EMOJIS.tick} answered` : `${EMOJIS.cross} ${run.stage || 'error'}`;
    const preview = run.responseText ? run.responseText.split('\n').find(line => line.trim()) || '' : '';

    const card = new ContainerBuilder()
      .setAccentColor(run.ok ? 0x57F287 : 0xED4245)
      .addTextDisplayComponents(text(
        `- ${EMOJIS.dev} **!code run** · ${status}\n` +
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
        `> Reply context: ${run.hadContext ? 'yes' : 'no'} · Thread round: ${run.threadRound || 1}\n` +
        `> Prompt enhancing: ${run.enhance ? 'on' : 'off'}${run.enhanceFailed ? ' (expansion failed, original used)' : ''}\n` +
        `> File mode: ${run.fileMode ? 'yes' : 'no'}${run.requestedFile ? ` · Requested name: \`${run.requestedFile}\`` : ''}`))
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(text(
        `**AI**\n` +
        `> Provider: ${run.provider || 'none'}\n` +
        `> Model: ${run.model || 'n/a'}\n` +
        `> Tokens: ${tokens}\n` +
        `> Tokens left: ${tokensLeft}\n` +
        `> AI time: ${run.aiMs != null ? (run.aiMs / 1000).toFixed(2) + 's' : 'n/a'} · Total time: ${took}s`));
    if (run.enhancedPrompt) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(text(`**Enhanced prompt** (${run.enhancedPrompt.length} chars)\n> ${clip(run.enhancedPrompt.replace(/\n+/g, ' '), 600)}`));
    }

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
    if (run.files?.length) {
      const sizes = run.files.map((f, i) => `\`${f}\`${run.fileSizes?.[i] ? ` (${run.fileSizes[i]} bytes)` : ''}`);
      card.addTextDisplayComponents(text(`**Files given:** ${sizes.join(', ')}`));
    }

    // The generated files also show as file cards inside the log embed
    const outputs = run.outputFiles || [];
    if (outputs.length) {
      card.addSeparatorComponents(new SeparatorBuilder());
      outputs.forEach((f, i) => {
        const name = f.name || run.files?.[i];
        if (name) card.addFileComponents(new FileBuilder().setURL(`attachment://${name}`));
      });
    }

    // The generated files, plus the full response as text
    const files = [...(run.outputFiles || [])];
    if (run.responseText) files.push(new AttachmentBuilder(Buffer.from(run.responseText, 'utf8'), { name: `response-${run.logId}.txt` }));

    await channel.send({ components: [card], files, flags: V2, allowedMentions: { parse: [] } });
  } catch (error) {
    console.error('❌ !code log failed:', error.message);
  }
}

module.exports = { logRun };
