const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'removemessages',
  aliases: [],
  execute: handlers.removemessages,
};
