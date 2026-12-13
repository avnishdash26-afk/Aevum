'use strict';
const { ContainerBuilder, MessageFlags, PermissionsBitField, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { getPrefix, setPrefix, DEFAULT_PREFIX } = require('../../utils/prefixStore');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };
const MAX_LENGTH = 5;

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

// Prefixes that would clash with Discord mentions and formatting, or with normal words and numbers
const BLOCKED_SYMBOLS = /[@#<>*_~`|\\]/;
const WORD_CHARS = /[\p{L}\p{N}]/u;

function checkPrefix(prefix) {
  if (!prefix || prefix.length > MAX_LENGTH) return `Use 1 to ${MAX_LENGTH} characters.`;
  if (/\s/.test(prefix)) return 'A prefix cannot contain spaces.';
  if (BLOCKED_SYMBOLS.test(prefix)) return 'That symbol is used by Discord for mentions and formatting. Pick another.';
  if (WORD_CHARS.test(prefix)) return 'Letters and numbers would make normal words run commands. Use a symbol instead.';
  return null;
}

// Posts each change to the owner's log channel, if one is set in .env
async function logChange(client, message, oldPrefix, newPrefix) {
  const channelId = process.env.PREFIX_LOG_CHANNEL_ID;
  if (!channelId) return;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased()) return;
    await channel.send({
      components: [card(
        `- ${EMOJIS.dev} **Prefix changed**\n` +
        `> Server: ${message.guild.name} · \`${message.guild.id}\`\n` +
        `> By: <@${message.author.id}> · \`${message.author.id}\`\n` +
        `> \`${oldPrefix}\` → \`${newPrefix}\`\n` +
        `-# <t:${Math.floor(Date.now() / 1000)}:F>`
      )],
      flags: V2,
      allowedMentions: NO_MENTIONS
    });
  } catch (error) {
    console.error('❌ Prefix log failed:', error.message);
  }
}

module.exports = {
  name: 'prefix',
  aliases: [],
  async execute(message, args, client) {
    const current = getPrefix(message.guild?.id);
    const who = `<@${message.author.id}>`;

    // Show the current prefix
    if (args.length === 0) {
      return message.reply({
        components: [card(`- ${EMOJIS.dev} **Prefix**\n> ${who}, this server's prefix is \`${current}\``)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'Prefixes are set per server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild) && message.author.id !== String(config.ownerId)) {
      return message.reply({ components: [errorCard('Permission required', `${who} needs the Manage Server permission to change the prefix.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const requested = args[0];

    // Reset to the default
    if (requested.toLowerCase() === 'reset') {
      setPrefix(message.guild.id, DEFAULT_PREFIX);
      await logChange(client, message, current, DEFAULT_PREFIX);
      return message.reply({
        components: [card(`- ${EMOJIS.tick} **Prefix reset**\n> ${who}, the prefix is back to \`${DEFAULT_PREFIX}\``, 0x57F287)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    const problem = checkPrefix(requested);
    if (problem) {
      return message.reply({ components: [errorCard('Invalid prefix', `${problem}\n> ${who}, the current prefix is still \`${current}\``)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    setPrefix(message.guild.id, requested);
    await logChange(client, message, current, requested);
    return message.reply({
      components: [card(`- ${EMOJIS.tick} **Prefix changed**\n> ${who}, the new prefix is \`${requested}\``, 0x57F287)],
      flags: V2, allowedMentions: NO_MENTIONS
    });
  }
};
