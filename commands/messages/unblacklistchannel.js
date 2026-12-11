const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'unblacklistchannel',
  aliases: [],
  execute: handlers.unblacklistchannel,
};
