'use strict';
const { ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const store = require('../../systems/premiumStore');
const premium = require('../../systems/premiumManager');
const { sendError } = premium;

module.exports = {
  name: 'pplist',
  async execute(message, args, client) {
    if (message.author.id !== String(config.ownerId)) return;

    const state = await store.load();
    const records = Object.values(state.premiums).filter(record => record.permanent && premium.activeRecord(record));
    const header = `- ${EMOJIS.crown} **Permanent Premium Servers**\n> **Active:** ${records.length}`;

    if (!records.length) {
      return message.reply({
        components: [new ContainerBuilder().setAccentColor(config.embedColor)
          .addTextDisplayComponents(new TextDisplayBuilder().setContent(header + '\n> No permanent Premium servers are active.'))],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] }
      });
    }

    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(header));

    // Components V2 messages stay readable and within limits at 20 servers per message.
    for (const record of records.slice(0, 20)) {
      const guild = client.guilds.cache.get(record.guildId);
      const activator = await premium.getUser(client, record.activatorId);
      container
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
          `**${guild?.name || 'Unknown server'}**\n` +
          `> **Server ID:** ${record.guildId}\n` +
          `> **Activated by:** ${activator?.tag || activator?.username || record.activatorId}\n` +
          `> **Activated:** <t:${Math.floor(record.activatedAt / 1000)}:F>`
        ));
    }

    if (records.length > 20) {
      container
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Showing 20 of ${records.length} servers.`));
    }

    return message.reply({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
  }
};
