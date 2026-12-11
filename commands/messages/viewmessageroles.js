const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'viewmessageroles',
  aliases: [],
  execute: handlers.viewmessageroles,
};
