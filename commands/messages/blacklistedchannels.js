const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'blacklistedchannels',
  aliases: [],
  execute: handlers.blacklistedchannels,
};
