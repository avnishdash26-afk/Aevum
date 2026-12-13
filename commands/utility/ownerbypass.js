'use strict';
const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const bypassStore = require('../../utils/bypassStore');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

// Posts each change to the log channel, if one is set in .env
async function logChange(client, message, on) {
  const channelId = process.env.OWNER_BYPASS_LOG_CHANNEL_ID;
  if (!channelId) return;
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased()) return;
    await channel.send({
      components: [card(
        `- ${EMOJIS.dev} **Owner bypass ${on ? 'on' : 'off'}**\n` +
        `> Server: ${message.guild.name} · \`${message.guild.id}\`\n` +
        `> By: <@${message.author.id}>\n` +
        `-# <t:${Math.floor(Date.now() / 1000)}:F>`
      )],
      flags: V2, allowedMentions: NO_MENTIONS
    });
  } catch (error) {
    console.error('❌ Owner bypass log failed:', error.message);
  }
}

// Owner only. Everyone else gets no reply.
module.exports = {
  name: 'ownerbypass',
  aliases: [],
  async execute(message, args, client) {
    if (message.author.id !== String(config.ownerId)) return;
    if (!message.guild) {
      return message.reply({ components: [card(`${EMOJIS.cross} | Server only\n> Owner bypass is set per server.`, 0xED4245)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const choice = (args[0] || '').toLowerCase();

    if (choice === 'on' || choice === 'off') {
      const on = choice === 'on';
      bypassStore.setOn(message.guild.id, on);
      await logChange(client, message, on);
      return message.reply({
        components: [card(
          `- ${EMOJIS.tick} **Owner bypass ${on ? 'on' : 'off'}**\n` +
          `> ${on ? 'Your permission checks are skipped in this server.' : 'Your permission checks apply normally in this server.'}`,
          0x57F287)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    const current = bypassStore.isOn(message.guild.id);
    return message.reply({
      components: [card(
        `- ${EMOJIS.dev} **Owner bypass**\n` +
        `> Status in this server: **${current ? 'on' : 'off'}**\n` +
        `> \`${config.prefix}ownerbypass on\` or \`${config.prefix}ownerbypass off\``)],
      flags: V2, allowedMentions: NO_MENTIONS
    });
  }
};
