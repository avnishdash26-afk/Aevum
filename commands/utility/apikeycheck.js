'use strict';
const { ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { PROVIDERS, checkWith } = require('../../utils/apiKeyProviders');
const store = require('../../utils/apiKeyStore');

const V2 = MessageFlags.IsComponentsV2;
const SHOW_CHANGES = 10;

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

module.exports = {
  name: 'apikeycheck',
  aliases: [],
  async execute(message) {
    if (message.author.id !== String(config.ownerId)) return;

    const records = store.listRecords();
    if (records.length === 0) {
      return message.reply({ components: [panel('- **API key check**\n> No keys to check.')], flags: V2, allowedMentions: { parse: [] } });
    }

    const sent = await message.reply({
      components: [panel(`- ${EMOJIS.clock} **API key check**\n> Checking ${records.length} key(s) now…`)],
      flags: V2, allowedMentions: { parse: [] }
    });

    const counts = { working: 0, exhausted: 0, dead: 0, unclear: 0 };
    const changes = [];

    for (const r of records) {
      const provider = PROVIDERS.find(p => p.id === r.providerId);
      let key = null;
      try {
        key = store.keyFor(r.id);
      } catch (error) {
        console.error('❌ Could not decrypt a stored key:', error.message);
      }
      if (!provider || !key) {
        counts.unclear++;
        continue;
      }

      const res = await checkWith(provider, key);
      key = null;

      let next = null;
      if (res.result === 'valid') next = 'working';
      else if (res.result === 'valid-no-credit') next = 'exhausted';
      else if (res.result === 'invalid') next = 'dead';

      if (!next) {
        counts.unclear++;
        continue;
      }
      counts[next]++;
      if (next !== r.status) {
        store.setStatus(r.id, next);
        changes.push(`**${r.providerName}** · \`${r.preview}\` · ${r.status} → ${next}`);
      }
    }

    const card = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- ${EMOJIS.tick} **API key check complete**\n` +
        `> ${EMOJIS.tick} Working: **${counts.working}** · ${EMOJIS.warn} Out of credit: **${counts.exhausted}**\n` +
        `> ${EMOJIS.cross} Dead: **${counts.dead}** · Could not confirm: **${counts.unclear}**`));

    if (changes.length) {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
          `**Changes**\n` + changes.slice(0, SHOW_CHANGES).map(c => `> ${c}`).join('\n') +
          (changes.length > SHOW_CHANGES ? `\n-# +${changes.length - SHOW_CHANGES} more` : '')));
    }

    await sent.edit({ components: [card], flags: V2 }).catch(() => {});
  }
};
