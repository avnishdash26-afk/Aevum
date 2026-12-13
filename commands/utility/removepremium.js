'use strict';
const { sendError } = require('../../systems/premiumManager');
const config = require('../../config');
const premium = require('../../systems/premiumManager');
const { panel, V2 } = require('../../systems/premiumInteractions');
module.exports = {
  name: 'removepremium',
  async execute(message, args, client) {
    if (!config.ownerId || message.author.id !== String(config.ownerId)) return;
    const guildId = String(args[0] || '').trim();
    if (!/^\d{15,22}$/.test(guildId)) return premium.sendUsage(message, 'removepremium', ['`!removepremium <server ID>`', 'Ends Premium for that server immediately.']);
    const result = await premium.removePremium(guildId, 'manual');
    if (!result.ok) return sendError(message, 'No Premium record was found for that server.');
    const notified = client.guilds.cache.has(guildId) ? await premium.notifyGuildOwner(client, guildId, 'Premium has ended for this server.') : false;
    const notice = notified ? 'The current server owner was notified privately.' : 'The bot could not privately reach the current server owner; no public fallback was sent.';
    return message.reply({ components: [panel('## Premium removed\nPremium was removed for server ID ' + guildId + '.\n' + notice)], flags: V2, allowedMentions: { parse: [] } });
  }
};
