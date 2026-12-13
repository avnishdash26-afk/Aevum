'use strict';
const { ContainerBuilder, MessageFlags, PermissionsBitField, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const disabledStore = require('../../utils/disabledStore');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usageCard = () =>
  card(
    `- ${EMOJIS.dev} **Disable a command**\n` +
    `> \`${config.prefix}disable <command>\` — turn a command off in this channel\n` +
    `> \`${config.prefix}disable all\` — turn every command off in this channel\n` +
    `> \`${config.prefix}disable <command> <#channel>\` — turn it off in another channel\n` +
    `> Protected commands (\`disable\`, \`enable\`, \`disabled\`, \`help\`) cannot be turned off.`
  );

// The channel from a mention or an ID
function resolveChannel(message, token) {
  const mentioned = message.mentions.channels.first();
  if (mentioned) return mentioned;
  const id = (token || '').replace(/[<#>]/g, '');
  if (/^\d{15,22}$/.test(id)) return message.guild.channels.cache.get(id) || null;
  return null;
}

// Posts each change to the log channel, if one is set in .env
async function logEvent(client, text) {
  const channelId = process.env.DISABLE_LOG_CHANNEL_ID;
  if (!channelId) return;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased()) return;
    await channel.send({ components: [card(text)], flags: V2, allowedMentions: NO_MENTIONS });
  } catch (error) {
    console.error('❌ Disable log failed:', error.message);
  }
}

module.exports = {
  name: 'disable',
  aliases: [],
  async execute(message, args, client) {
    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'Commands can only be disabled in a server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const isOwner = message.author.id === String(config.ownerId);
    if (!isOwner && !message.member.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
      return message.reply({ components: [errorCard('Permission required', `<@${message.author.id}> needs Manage Channels to disable commands.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    if (args.length === 0) {
      return message.reply({ components: [usageCard()], flags: V2, allowedMentions: NO_MENTIONS });
    }

    let channel = message.channel;
    if (args[1]) {
      channel = resolveChannel(message, args[1]);
      if (!channel || !channel.isTextBased()) {
        return message.reply({ components: [errorCard('Channel not found', 'Mention a text channel or use its ID.')], flags: V2, allowedMentions: NO_MENTIONS });
      }
    }

    const target = args[0].toLowerCase();
    const where = `<#${channel.id}>`;
    const by = `<@${message.author.id}>`;

    if (target === 'all') {
      disabledStore.disableAll(message.guild.id, channel.id);
      await logEvent(client, `- ${EMOJIS.dev} **All commands disabled**\n> Channel: ${where}\n> By: ${by}`);
      return message.reply({
        components: [card(
          `- ${EMOJIS.tick} **All commands disabled**\n` +
          `> All commands are now off in ${where}, except the protected commands.`,
          0x57F287)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    const command = client.commands.get(target);
    if (!command) {
      return message.reply({ components: [errorCard('Unknown command', `No command named \`${target}\` was found.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (disabledStore.isProtected(command.name)) {
      return message.reply({ components: [errorCard('Protected command', `\`${command.name}\` cannot be turned off.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const changed = disabledStore.disable(message.guild.id, channel.id, command.name);
    if (!changed) {
      return message.reply({
        components: [card(`- ${EMOJIS.dev} **No change**\n> \`${command.name}\` is already off in ${where}.`)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    await logEvent(client, `- ${EMOJIS.dev} **Command disabled**\n> Command: \`${command.name}\`\n> Channel: ${where}\n> By: ${by}`);
    return message.reply({
      components: [card(
        `- ${EMOJIS.tick} **Command disabled**\n` +
        `> \`${command.name}\` is now off in ${where}.`,
        0x57F287)],
      flags: V2, allowedMentions: NO_MENTIONS
    });
  }
};
