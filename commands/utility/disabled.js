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

module.exports = {
  name: 'disabled',
  aliases: [],
  async execute(message) {
    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'Disabled commands are listed per server channel.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const isOwner = message.author.id === String(config.ownerId);
    if (!isOwner && !message.member.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
      return message.reply({ components: [errorCard('Permission required', `<@${message.author.id}> needs Manage Channels to view disabled commands.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const where = `<#${message.channel.id}>`;
    const current = disabledStore.list(message.guild.id, message.channel.id);

    if (current.all) {
      const exceptions = current.enabled.length ? current.enabled.map(name => `\`${name}\``).join(', ') : 'none';
      return message.reply({
        components: [card(
          `- ${EMOJIS.dev} **Disabled commands**\n` +
          `> All commands are off in ${where}.\n` +
          `> Turned back on: ${exceptions}`)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    if (current.names.length === 0) {
      return message.reply({
        components: [card(`- ${EMOJIS.dev} **Disabled commands**\n> No commands are turned off in ${where}.`)],
        flags: V2, allowedMentions: NO_MENTIONS
      });
    }

    const names = current.names.map(name => `\`${name}\``).join(', ');
    return message.reply({
      components: [card(`- ${EMOJIS.dev} **Disabled commands**\n> Off in ${where}: ${names}`)],
      flags: V2, allowedMentions: NO_MENTIONS
    });
  }
};
