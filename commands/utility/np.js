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

// Owner only. Anyone else gets no reply.
module.exports = {
  name: 'np',
  aliases: [],
  async execute(message, args, client) {
    if (message.author.id !== String(config.ownerId)) return;

    const sub = (args[0] || '').toLowerCase();

    if (sub === 'block') {
      const target = await findTarget(message, args[1] || '', client);
      if (!target) {
        return message.reply({ components: [errorCard('User not found', `Use \`${config.prefix}np block @user\` or \`${config.prefix}np block <user id>\`.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      if (store.isBlocked(target.id)) {
        return message.reply({ components: [errorCard('Already blocked', `<@${target.id}> is already on the block list.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      const { removed } = store.block(target.id, message.author.id);
      await logEvent(client,
        `- ${EMOJIS.cross} **No-prefix user blocked**\n` +
        `> User: <@${target.id}> · \`${target.id}\`\n` +
        `> Access removed in ${removed} server(s)\n` +
        `> By: <@${message.author.id}>`);
      return message.reply({
        components: [card(`- ${EMOJIS.tick} **Blocked**\n> <@${target.id}> cannot be given no-prefix access in any server. Access removed in ${removed} server(s).`, 0x57F287)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    if (sub === 'unblock') {
      const target = await findTarget(message, args[1] || '', client);
      if (!target) {
        return message.reply({ components: [errorCard('User not found', `Use \`${config.prefix}np unblock @user\` or \`${config.prefix}np unblock <user id>\`.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      if (!store.unblock(target.id)) {
        return message.reply({ components: [errorCard('Not blocked', `<@${target.id}> is not on the block list.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      await logEvent(client,
        `- ${EMOJIS.tick} **No-prefix user unblocked**\n` +
        `> User: <@${target.id}> · \`${target.id}\`\n` +
        `> By: <@${message.author.id}>`);
      return message.reply({
        components: [card(`- ${EMOJIS.tick} **Unblocked**\n> <@${target.id}> can be given no-prefix access again.`, 0x57F287)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    if (sub === 'blocklist') {
      const rows = store.blocklist();
      if (rows.length === 0) {
        return message.reply({ components: [card(`- ${EMOJIS.dev} **No-prefix block list**\n> Nobody is blocked.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      const lines = rows.slice(0, MAX_LIST).map(row => `> <@${row.userId}> · \`${row.userId}\` · blocked <t:${Math.floor(row.blockedAt / 1000)}:R>`);
      const more = rows.length > MAX_LIST ? `\n-# +${rows.length - MAX_LIST} more` : '';
      return message.reply({ components: [card(`- ${EMOJIS.dev} **No-prefix block list** (${rows.length})\n${lines.join('\n')}${more}`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    return message.reply({
      components: [card(
        `- ${EMOJIS.dev} **No-prefix block tools**\n` +
        `> \`${config.prefix}np block @user\` — block a user from no-prefix access in every server\n` +
        `> \`${config.prefix}np unblock @user\` — lift the block\n` +
        `> \`${config.prefix}np blocklist\` — see who is blocked`)],
      flags: V2, allowedMentions: NO_MENTIONS
    });
  }
};
