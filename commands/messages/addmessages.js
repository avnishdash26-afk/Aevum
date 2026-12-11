const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'addmessages',
  aliases: [],
  execute: handlers.addmessages,
};
