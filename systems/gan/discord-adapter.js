'use strict';
// The only file that talks to Discord for GAN relays, reports and private messages.
// Everything else calls these functions, so the logic can be tested without Discord.
const { RULES_TEXT } = require('./texts');
const { acceptanceContainer, registrationContainer, reviewContainer, row, timeOf, COMPONENTS_V2_FLAG } = require('../../utils/gan/containers');

const NO_MENTIONS = { parse: [] };
const v2 = (container, files = []) => ({ components: [container], flags: COMPONENTS_V2_FLAG, allowedMentions: NO_MENTIONS, ...(files.length ? { files } : {}) });

function acceptanceRows(messageId) {
  return [row([
    { style: 3, label: 'Accept', customId: `gan:accept:${messageId}` },
    { style: 4, label: 'Reject', customId: `gan:reject:${messageId}` }
  ])];
}

function createAdapter(client, channels, log = console) {
  const channel = id => client.channels.fetch(id);

  return {
    async sendContainer(channelId, container, files = []) {
      const ch = await channel(channelId);
      const msg = await ch.send(v2(container, files));
      return msg.id;
    },

    async editContainer(channelId, messageId, container, files = []) {
      const ch = await channel(channelId);
      const msg = await ch.messages.fetch(messageId);
      await msg.edit(v2(container, files));
    },

    async deleteMessage(channelId, messageId) {
      const ch = await channel(channelId);
      const msg = await ch.messages.fetch(messageId).catch(() => null);
      if (msg) await msg.delete();
    },

    async dm(discordId, text) {
      const user = await client.users.fetch(discordId);
      await user.send({ content: text, allowedMentions: NO_MENTIONS });
    },

    // Shows the rules and the Accept and Reject buttons. If private messages are closed, this throws and
    // the user can use /gan pending instead.
    async askAcceptance(discordId, info) {
      const user = await client.users.fetch(discordId);
      await user.send(v2(acceptanceContainer({ anonId: info.anonId, rulesText: RULES_TEXT, rows: acceptanceRows(info.messageId) })));
    },

    async sendReview(seq, anonId, text, analysis) {
      if (!channels.review) return;
      const ch = await channel(channels.review);
      await ch.send(v2(reviewContainer({ seq, anonId, text, analysis })));
    },

    async postReport(channelId, container) {
      const ch = await channel(channelId);
      const msg = await ch.send(v2(container));
      return msg.id;
    },

    async editReport(channelId, messageId, container) {
      const ch = await channel(channelId);
      const msg = await ch.messages.fetch(messageId);
      await msg.edit(v2(container));
    },

    // A short warning in the channel, removed after a few seconds.
    async temporary(channelId, text, ms = 7000) {
      const ch = await channel(channelId);
      const msg = await ch.send({ content: text, allowedMentions: NO_MENTIONS });
      setTimeout(() => msg.delete().catch(() => {}), ms);
      return msg.id;
    },

    // Logs an avatar change in the avatar channel: the old and new picture, and who changed it.
    async logAvatar(info) {
      if (!channels.avatar) return;
      const ch = await channel(channels.avatar);
      const pictures = [info.oldUrl, info.newUrl].filter(Boolean).map(url => ({ media: { url } }));
      const card = {
        type: 17,
        accent_color: 0x5865F2,
        components: [
          { type: 10, content: '**Avatar changed**' },
          { type: 10, content: `**Anonymous ID:** ${info.anonId}\\n**Real account:** \\`${info.discordId}\\` · ${info.username}` },
          { type: 10, content: `${timeOf(info.at)}${info.oldUrl ? '' : ' · no earlier picture'}` },
          { type: 12, items: pictures }
        ]
      };
      await ch.send(v2(card));
    },

    async postFollowup(channelId, text) {
      const ch = await channel(channelId);
      await ch.send({ content: text, allowedMentions: NO_MENTIONS });
    },

    async notifyRegistration(info) {
      if (!channels.registration) return;
      try {
        const ch = await channel(channels.registration);
        await ch.send(v2(registrationContainer(info)));
      } catch (error) {
        log.error('GAN registration notice failed:', error.message);
      }
    }
  };
}

module.exports = { createAdapter, acceptanceRows, NO_MENTIONS };
