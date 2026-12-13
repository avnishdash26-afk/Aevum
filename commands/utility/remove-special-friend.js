'use strict';
const { sendError } = require('../../systems/premiumManager');
const config = require('../../config');
const premium = require('../../systems/premiumManager');
function getId(input) { const m = String(input || '').match(/^(?:<@!?(\d+)>|(\d{15,22}))$/); return m ? (m[1] || m[2]) : null; }
module.exports = {
  name: 'remove-special-friend',
  async execute(message, args) {
    if (!config.ownerId || message.author.id !== String(config.ownerId)) return;
    const userId = getId(args[0]);
    if (!userId) return premium.sendUsage(message, 'remove-special-friend', ['`!remove-special-friend <user mention or ID>`', 'Removes Special Friend access and invalidates their pending requests.']);
    const result = await premium.removeSpecialFriend(userId);
    if (!result.ok) return sendError(message, 'That user is not an active Special Friend.');
    return message.reply({ content: 'Special Friend access was removed for user ID ' + userId + '.', allowedMentions: { parse: [] } });
  }
};
