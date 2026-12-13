'use strict';
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const premium = require('../../systems/premiumManager');
const { sendError } = premium;
const { panel, V2 } = require('../../systems/premiumInteractions');

module.exports = {
  name: 'enablepremium',
  async execute(message, args) {
    if (message.author.id !== String(config.ownerId)) {
      // Special Friends use the private activation flow, handled by redeempremium.
      if (await premium.isActiveSpecialFriend(message.author.id)) {
        return require('./redeempremium').execute(message, args);
      }
      return;
    }

    if (!args[0]) {
      return premium.sendUsage(message, 'enablepremium', [
        '`!enablepremium <duration>`',
        'Durations: `30s` `15m` `2h` `7d` `2w` `1mo` `1y` `permanent`',
        'Extensions are allowed only when fewer than 10 days remain.'
      ]);
    }

    if (!message.guild) return sendError(message, 'Server only', 'Run this command inside the server you want to activate Premium for.');

    const duration = premium.parseDuration(args[0]);
    if (!duration.ok) return sendError(message, 'Invalid duration', duration.reason);

    const result = await premium.activatePremium(message.guild.id, duration, message.author.id, 'owner');
    if (!result.ok) {
      const reasons = {
        'already-permanent': ['Premium is already permanent', 'This server already has permanent Premium, so it cannot be changed.'],
        'extension-not-eligible': ['Extension not allowed', 'Premium can only be extended when fewer than 10 days remain.'],
        'duration-too-large': ['Duration too large', 'Choose a shorter duration.']
      };
      const [reason, detail] = reasons[result.reason] || ['Premium not changed', 'Premium could not be activated with that duration.'];
      return sendError(message, reason, detail);
    }

    const lines = [
      `- ${EMOJIS.tick} **Premium ${result.extended ? 'extended' : 'enabled'}**`,
      `> **Server:** ${message.guild.name}`,
      `> **Duration added:** ${duration.label}`,
      `> **Expires:** ${result.permanent ? 'Never (permanent)' : `<t:${Math.floor(result.expiresAt / 1000)}:F>`}`,
      `> **Remaining:** ${result.permanent ? 'Permanent' : premium.formatRemaining(result.expiresAt - Date.now())}`
    ];
    if (result.extended) lines.push('-# The duration was added to the existing expiry.');
    return message.reply({ components: [panel(lines.join('\n'), 0x57F287)], flags: V2, allowedMentions: { parse: [] } });
  }
};
