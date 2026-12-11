const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'blacklistchannel',
  aliases: [],
  execute: handlers.blacklistchannel,
};
