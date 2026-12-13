'use strict';
const { sendError } = require('../../systems/premiumManager');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const premium = require('../../systems/premiumManager');
const { V2 } = require('../../systems/premiumInteractions');
module.exports = {
  name: 'redeempremium', aliases: ['activatepremium', 'claimpremium'],
  async execute(message, args) {
    if (!(await premium.isActiveSpecialFriend(message.author.id))) return;
    if (!message.guild) return sendError(message, 'Use this command in the server where you want Premium.');
    const duration = premium.parseDuration(args[0] || '');
    if (!duration.ok) return sendError(message, duration.reason);
    const request = await premium.createActivationSession(message.author.id, message.guild.id, duration);
    if (!request.ok) return sendError(message, 'Request not started', request.reason === 'not-active' ? 'Check your private access and try again.' : request.reason);
    const dm = await message.author.send({
      components: [new ContainerBuilder().setAccentColor(config.embedColor)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent('## Private Premium activation\nServer: **' + message.guild.name + '** (' + message.guild.id + ')\nRequested duration: **' + (duration.permanent ? 'Permanent' : duration.label) + '**\n\nPress the button to enter your redeem code privately. This session expires in 10 minutes.'))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('premium:redeem-open:' + request.requestId).setLabel('Enter redeem code').setStyle(ButtonStyle.Primary)))],
      flags: V2, allowedMentions: { parse: [] }
    }).catch(() => null);
    if (!dm) { await premium.rejectActivationSession(request.requestId, message.author.id); return sendError(message, 'I could not DM you. No code was requested or exposed; enable DMs and try again.'); }
    return message.reply('Check your DMs to continue the private Premium activation process.');
  }
};
