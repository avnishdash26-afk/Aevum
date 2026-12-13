'use strict';
const { ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const store = require('../../utils/apiKeyStore');

const V2 = MessageFlags.IsComponentsV2;
const LIMIT = 15;

const statusLabel = status =>
  status === 'working' ? `${EMOJIS.tick} working`
    : status === 'exhausted' ? `${EMOJIS.warn} out of credit`
      : `${EMOJIS.cross} dead`;

module.exports = {
  name: 'apikeys',
  aliases: [],
  async execute(message) {
    // Owner only; everyone else gets no reply
    if (message.author.id !== String(config.ownerId)) return;

    const records = store.listRecords().sort((a, b) => b.addedAt - a.addedAt);
    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- ${EMOJIS.dev} **Contributed API keys** (${records.length})\n-# Keys are never shown, only previews`));

    if (records.length === 0) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('> No keys have been contributed yet.'));
    }

    for (const r of records.slice(0, LIMIT)) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
          `**${r.providerName}** · \`${r.preview}\`\n` +
          `> User: <@${r.userId}> · \`${r.userId}\`\n` +
          `> Status: ${statusLabel(r.status)} · Added <t:${Math.floor(r.addedAt / 1000)}:R>`));
    }

    if (records.length > LIMIT) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Showing ${LIMIT} of ${records.length}. Use \`${config.prefix}apikeystats\` for totals.`));
    }

    return message.reply({ components: [card], flags: V2, allowedMentions: { parse: [] } });
  }
};
