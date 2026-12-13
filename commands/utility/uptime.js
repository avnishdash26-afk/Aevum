'use strict';
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { getLongestStreak } = require('../../systems/uptimeTracker');

const V2 = MessageFlags.IsComponentsV2;
const REFRESH_ID = 'uptime_refresh';
const COLLECT_MS = 60 * 1000;

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorPanel = (reason, detail) =>
  panel(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

// "2d 3h 14m 9s" style, leaving out empty larger units
function formatDuration(totalSeconds) {
  const s = Math.floor(totalSeconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  parts.push(`${sec}s`);
  return parts.join(' ');
}

// 10-segment bar showing the current run against the best streak
function progressBar(current, target) {
  if (!target || target <= 0) return '▰'.repeat(10);
  const filled = Math.min(10, Math.round((current / target) * 10));
  return '▰'.repeat(filled) + '▱'.repeat(10 - filled);
}

function buildContainer(client, disabled = false) {
  const uptimeSec = process.uptime();
  const startedAt = Math.floor((Date.now() - uptimeSec * 1000) / 1000);
  const longest = getLongestStreak();
  const isRecord = longest === 0 || uptimeSec >= longest;

  const status = uptimeSec < 600
    ? { icon: EMOJIS.warn, text: 'Just started' }
    : uptimeSec >= 86400
      ? { icon: EMOJIS.tick, text: 'Stable for over a day' }
      : { icon: EMOJIS.tick, text: 'Running smoothly' };

  const streakLine = isRecord
    ? `${EMOJIS.star} **New record!** This run is the longest so far.`
    : `\`${progressBar(uptimeSec, longest)}\` ${Math.round((uptimeSec / longest) * 100)}% of the best streak`;

  const servers = client.guilds.cache.size;
  const members = client.guilds.cache.reduce((sum, g) => sum + (g.memberCount || 0), 0);
  const commands = new Set(client.commands.values()).size;
  const memoryMb = (process.memoryUsage().rss / 1024 / 1024).toFixed(1);
  const now = Math.floor(Date.now() / 1000);

  return new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `- ${EMOJIS.clock} **Uptime**\n` +
      `-# Online since <t:${startedAt}:F> · <t:${startedAt}:R>`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `**Current run**\n` +
      `> ${status.icon} **${formatDuration(uptimeSec)}**\n` +
      `> ${status.text}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `**Longest streak**\n` +
      `> **${formatDuration(longest)}**\n` +
      `> ${streakLine}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `**Bot**\n` +
      `> Servers: **${servers}** · Members: **${members}**\n` +
      `> Commands loaded: **${commands}** · Memory: **${memoryMb} MB**`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Refreshed <t:${now}:R>`))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(REFRESH_ID)
        .setLabel('Refresh')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled)
    ));
}

module.exports = {
  name: 'uptime',
  aliases: [],
  async execute(message, args, client) {
    let sent;
    try {
      sent = await message.reply({
        components: [buildContainer(client)],
        flags: V2,
        allowedMentions: { parse: [] }
      });
    } catch {
      await message.reply({
        components: [errorPanel('Could not show uptime', 'Please try again in a moment.')],
        flags: V2,
        allowedMentions: { parse: [] }
      }).catch(() => {});
      return;
    }

    const collector = sent.createMessageComponentCollector({
      filter: i => i.customId === REFRESH_ID,
      time: COLLECT_MS
    });

    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({
          components: [errorPanel('Not your command', 'Only the person who ran this can refresh it.')],
          flags: V2 | MessageFlags.Ephemeral
        }).catch(() => {});
        return;
      }
      await interaction.update({
        components: [buildContainer(client)],
        flags: V2,
        allowedMentions: { parse: [] }
      }).catch(() => {});
    });

    collector.on('end', async () => {
      await sent.edit({ components: [buildContainer(client, true)], flags: V2 }).catch(() => {});
    });
  }
};
