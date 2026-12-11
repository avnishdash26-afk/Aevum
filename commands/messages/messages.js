const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'messages',
  aliases: ['m'],
  execute: handlers.messages,
};
