'use strict';
const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const store = require('../../utils/noprefixStore');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

// The user from a mention, or from a numeric ID
async function findTarget(message, token, client) {
  const mentioned = message.mentions.users.first();
  if (mentioned) return mentioned;
  if (/^\d{15,22}$/.test(token)) return client.users.fetch(token).catch(() => null);
  return null;
}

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

module.exports = {
  name: 'npd',
  aliases: [],
  async execute(message, args, client) {
    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'No-prefix access is set per server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const isOwner = message.author.id === String(config.ownerId);
    const isServerOwner = message.guild.ownerId === message.author.id;
    if (!isOwner && !isServerOwner) {
      return message.reply({ components: [errorCard('Permission required', 'Only the server owner or the bot owner can remove no-prefix access.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    if (args.length < 1) {
      return message.reply({ components: [card(`- ${EMOJIS.dev} **Remove no-prefix**\n> \`${config.prefix}npd @user\` — remove a user's no-prefix access in this server`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const target = await findTarget(message, args[0], client);
    if (!target) {
      return message.reply({ components: [errorCard('User not found', 'Mention a user or use their ID.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    if (!store.revoke(message.guild.id, target.id)) {
      return message.reply({ components: [errorCard('No access to remove', `<@${target.id}> has no no-prefix access in this server.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    await logEvent(client,
      `- ${EMOJIS.cross} **No-prefix removed**\n` +
      `> User: <@${target.id}> · \`${target.id}\`\n` +
      `> Server: ${message.guild.name} · \`${message.guild.id}\`\n` +
      `> By: <@${message.author.id}>`);

    return message.reply({
      components: [card(`- ${EMOJIS.tick} **No-prefix removed**\n> <@${target.id}> no longer has no-prefix access in this server.`, 0x57F287)],
      flags: V2, allowedMentions: NO_MENTIONS
    });
  }
};
