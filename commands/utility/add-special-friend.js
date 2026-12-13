'use strict';
const { sendError } = require('../../systems/premiumManager');
const config = require('../../config');
const premium = require('../../systems/premiumManager');
const { panel, V2 } = require('../../systems/premiumInteractions');
function getId(input) { const m = String(input || '').match(/^(?:<@!?(\d+)>|(\d{15,22}))$/); return m ? (m[1] || m[2]) : null; }
module.exports = {
  name: 'add-special-friend',
  async execute(message, args, client) {
    if (!config.ownerId || message.author.id !== String(config.ownerId)) return;
    const userId = getId(args[0]);
    if (!userId) return premium.sendUsage(message, 'add-special-friend', ['`!add-special-friend <user mention or ID>`', 'Adds a Special Friend and privately sends them a redeem code.']);
    const user = await premium.getUser(client, userId);
    if (!user) return sendError(message, 'I could not find that Discord user.');
    const result = await premium.addSpecialFriend(userId);
    if (!result.ok) return sendError(message, 'That user is already an active Special Friend. Their current code was not changed.');
    const delivered = await user.send({ content: 'You have been added as a Special Friend. Your private redeem code is: **' + result.code + '**\nKeep it private. It can be reused for eligible Premium activation requests.', allowedMentions: { parse: [] } }).then(() => true, () => false);
    if (!delivered) return message.reply({ components: [panel('## Special Friend added\nThe user could not receive a DM. No code was posted here. Use ' + config.prefix + 'special-friend-list to view the current code privately.', 0xED9E2D)], flags: V2, allowedMentions: { parse: [] } });
    return message.reply({ components: [panel('## Special Friend added\n<@' + userId + '> was added and the redeem code was delivered privately.')], flags: V2, allowedMentions: { parse: [] } });
  }
};
