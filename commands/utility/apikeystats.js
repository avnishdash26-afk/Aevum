'use strict';
const { ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const store = require('../../utils/apiKeyStore');

const V2 = MessageFlags.IsComponentsV2;
const DAY_MS = 24 * 60 * 60 * 1000;

module.exports = {
  name: 'apikeystats',
  aliases: [],
  async execute(message) {
    if (message.author.id !== String(config.ownerId)) return;

    const records = store.listRecords();
    const byProvider = {};
    for (const r of records) {
      const entry = byProvider[r.providerId] || (byProvider[r.providerId] = { name: r.providerName, total: 0, working: 0, exhausted: 0, dead: 0 });
      entry.total++;
      entry[r.status] = (entry[r.status] || 0) + 1;
    }

    const totals = {
      total: records.length,
      working: records.filter(r => r.status === 'working').length,
      exhausted: records.filter(r => r.status === 'exhausted').length,
      dead: records.filter(r => r.status === 'dead').length,
      contributors: new Set(records.map(r => r.userId)).size,
      last24h: records.filter(r => r.addedAt >= Date.now() - DAY_MS).length
    };

    const providerLines = Object.values(byProvider)
      .sort((a, b) => b.total - a.total)
      .slice(0, 20)
      .map(e => `> **${e.name}** · ${e.total} total · ${e.working} working · ${e.exhausted} out of credit · ${e.dead} dead`);

    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- ${EMOJIS.dev} **API key pool**\n` +
        `> Total keys: **${totals.total}** · Contributors: **${totals.contributors}**\n` +
        `> ${EMOJIS.tick} Working: **${totals.working}** · ${EMOJIS.warn} Out of credit: **${totals.exhausted}** · ${EMOJIS.cross} Dead: **${totals.dead}**\n` +
        `> Added in the last 24 hours: **${totals.last24h}**`));

    if (providerLines.length) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**By provider**\n${providerLines.join('\n')}`));
    }

    return message.reply({ components: [card], flags: V2, allowedMentions: { parse: [] } });
  }
};
