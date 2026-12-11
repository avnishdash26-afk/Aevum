const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'setmessagerole',
  aliases: [],
  execute: handlers.setmessagerole,
};
