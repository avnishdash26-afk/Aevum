'use strict';
const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const store = require('../../utils/noprefixStore');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };
const MAX_LIST = 25;

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usageCard = () =>
  card(
    `- ${EMOJIS.dev} **No-prefix access**\n` +
    `> \`${config.prefix}npe @user 1h\` — let a user run commands without the prefix for 1 hour\n` +
    `> Durations: \`30s\`, \`10m\`, \`2h\`, \`7d\`, or \`permanent\`\n` +
    `> \`${config.prefix}npe list\` — who has access in this server`
  );

const isBotOwner = id => id === String(config.ownerId);

// The user from a mention, or from a numeric ID
async function findTarget(message, token, client) {
  const mentioned = message.mentions.users.first();
  if (mentioned) return mentioned;
  if (/^\d{15,22}$/.test(token)) return client.users.fetch(token).catch(() => null);
  return null;
}

// Posts to the no-prefix log channel, if one is set in .env
async function logEvent(client, text) {
  const channelId = process.env.NPE_LOG_CHANNEL_ID;
  if (!channelId) return;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased()) return;
    await channel.send({ components: [card(text)], flags: V2, allowedMentions: NO_MENTIONS });
  } catch (error) {
    console.error('❌ No-prefix log failed:', error.message);
  }
}

const whenText = entry => (entry.expires === null ? 'Permanent' : `<t:${Math.floor(entry.expires / 1000)}:F>`);

// Checks every minute and logs anything that just expired
function startWatcher(client) {
  const timer = setInterval(async () => {
    for (const entry of store.purgeExpired()) {
      await logEvent(client,
        `- ${EMOJIS.dev} **No-prefix expired**\n` +
        `> User: <@${entry.userId}> · server \`${entry.guildId}\`\n` +
        `> Expired: <t:${Math.floor(entry.expires / 1000)}:F>`);
    }
  }, store.CHECK_EVERY_MS);
  timer.unref?.();
  return timer;
}

module.exports = {
  name: 'npe',
  aliases: [],
  startWatcher,
  async execute(message, args, client) {
    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'No-prefix access is set per server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const isOwner = isBotOwner(message.author.id);
    const isServerOwner = message.guild.ownerId === message.author.id;
    if (!isOwner && !isServerOwner) {
      return message.reply({ components: [errorCard('Permission required', 'Only the server owner or the bot owner can grant no-prefix access.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    // List who has access here (the bot owner can add "all" to see every server)
    if (args[0]?.toLowerCase() === 'list') {
      const rows = args[1]?.toLowerCase() === 'all' && isOwner
        ? store.listAll()
        : store.listGuild(message.guild.id).map(entry => ({ guildId: message.guild.id, ...entry }));
      if (rows.length === 0) {
        return message.reply({ components: [card(`- ${EMOJIS.dev} **No-prefix list**\n> Nobody has no-prefix access here right now.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      const lines = rows.slice(0, MAX_LIST).map(row =>
        `> <@${row.userId}> · ${row.label} · ${whenText(row)}` + (args[1]?.toLowerCase() === 'all' ? ` · server \`${row.guildId}\`` : '')
      );
      const more = rows.length > MAX_LIST ? `\n-# +${rows.length - MAX_LIST} more` : '';
      return message.reply({ components: [card(`- ${EMOJIS.dev} **No-prefix list** (${rows.length})\n${lines.join('\n')}${more}`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    if (args.length < 2) {
      return message.reply({ components: [usageCard()], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const target = await findTarget(message, args[0], client);
    if (!target) {
      return message.reply({ components: [errorCard('User not found', 'Mention a user or use their ID.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (target.bot) {
      return message.reply({ components: [errorCard('Not allowed', 'Bots cannot get no-prefix access.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (store.isBlocked(target.id)) {
      return message.reply({ components: [errorCard('Not allowed', 'This user cannot be given no-prefix access.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const duration = store.parseDuration(args[1]);
    if (duration.error) {
      return message.reply({ components: [errorCard('Invalid duration', duration.error)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const record = store.grant(message.guild.id, target.id, duration, message.author.id);
    await logEvent(client,
      `- ${EMOJIS.tick} **No-prefix granted**\n` +
      `> User: <@${target.id}> · \`${target.id}\`\n` +
      `> Server: ${message.guild.name} · \`${message.guild.id}\`\n` +
      `> Duration: ${record.label} · Expires: ${whenText(record)}\n` +
      `> By: <@${message.author.id}>`);

    return message.reply({
      components: [card(
        `- ${EMOJIS.tick} **No-prefix granted**\n` +
        `> <@${target.id}> can run commands without the prefix in this server.\n` +
        `> Duration: ${record.label} · Expires: ${whenText(record)}\n` +
        `> Granted by <@${message.author.id}>`, 0x57F287)],
      flags: V2, allowedMentions: NO_MENTIONS
    });
  }
};
