const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'setresettime',
  aliases: [],
  execute: handlers.setresettime,
};
