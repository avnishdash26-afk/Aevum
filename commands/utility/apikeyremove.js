'use strict';
const { ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { PROVIDERS } = require('../../utils/apiKeyProviders');
const store = require('../../utils/apiKeyStore');

const V2 = MessageFlags.IsComponentsV2;

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

module.exports = {
  name: 'apikeyremove',
  aliases: [],
  async execute(message, args) {
    if (message.author.id !== String(config.ownerId)) return;

    const userId = String(args[0] || '').replace(/[<@!>]/g, '');
    const providerId = String(args[1] || '').toLowerCase();

    if (!/^\d{15,22}$/.test(userId) || !providerId) {
      const ids = PROVIDERS.filter(p => p.enabled).map(p => `\`${p.id}\``).join(', ');
      return message.reply({
        components: [panel(
          `- ${EMOJIS.dev} **API key remove usage**\n` +
          `> \`${config.prefix}apikeyremove <userId> <provider>\`\n` +
          `> Providers: ${ids}`)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    const record = store.listRecords().find(r => r.userId === userId && r.providerId === providerId);
    if (!record) {
      return message.reply({
        components: [panel(`${EMOJIS.cross} | No key found\n> User \`${userId}\` has no \`${providerId}\` key.`, 0xED4245)],
        flags: V2, allowedMentions: { parse: [] }
      });
    }

    store.removeRecord(record.id);
    return message.reply({
      components: [panel(
        `- ${EMOJIS.tick} **Key removed**\n` +
        `> Provider: **${record.providerName}** · \`${record.preview}\`\n` +
        `> User: <@${userId}> · \`${userId}\`\n` +
        `> Removed by: ${message.author} · <t:${Math.floor(Date.now() / 1000)}:F>`, 0x57F287)],
      flags: V2, allowedMentions: { parse: [] }
    });
  }
};
