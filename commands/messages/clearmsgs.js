const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'clearmsgs',
  aliases: ['clearmessages', 'resetmsgs', 'resetmessages'],
  execute: handlers.clearmsgs,
};
