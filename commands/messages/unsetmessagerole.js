const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'unsetmessagerole',
  aliases: [],
  execute: handlers.unsetmessagerole,
};
