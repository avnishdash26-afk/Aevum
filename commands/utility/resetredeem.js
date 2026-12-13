'use strict';
const { sendError } = require('../../systems/premiumManager');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const store = require('../../systems/premiumStore');
const premium = require('../../systems/premiumManager');
const config = require('../../config');
const { V2, panel } = require('../../systems/premiumInteractions');
module.exports = {
  name: 'resetredeem',
  async execute(message) {
    const state = await store.load();
    if (!state.specialFriends[message.author.id]?.active) return;
    const request = await premium.createResetRequest(message.author.id);
    if (!request.ok) return sendError(message, 'Your reset request could not be created.');
    const dm = await message.author.send({
      components: [new ContainerBuilder().setAccentColor(config.embedColor)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## Reset redeem code?\nConfirm to rotate your current code and receive a new one privately. Reject to keep your current code. This request expires in 2 minutes.'))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('premium:reset:' + request.requestId + ':yes').setLabel('Confirm').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('premium:reset:' + request.requestId + ':no').setLabel('Reject').setStyle(ButtonStyle.Secondary)
        ))],
      flags: V2, allowedMentions: { parse: [] }
    }).catch(() => null);
    if (!dm) {
      await store.update(draft => { delete draft.resetRequests[request.requestId]; });
      return sendError(message, 'I could not DM you. No code was changed; enable DMs and try again.');
    }
    await premium.attachResetMessage(request.requestId, dm);
    setTimeout(async () => {
      await store.update(draft => { const pending = draft.resetRequests[request.requestId]; if (pending && pending.expiresAt <= Date.now()) delete draft.resetRequests[request.requestId]; }).catch(() => {});
      try {
        const fresh = await dm.channel.messages.fetch(dm.id);
        if (JSON.stringify(fresh.components).includes('premium:reset:' + request.requestId + ':')) {
          await fresh.edit({ components: [panel('## Reset request expired\nYour current redeem code was not changed.')], flags: V2, allowedMentions: { parse: [] } });
        }
      } catch {}
    }, 120_000).unref?.();
    return message.reply('Check your DMs to confirm or reject the redeem-code reset.');
  }
};
