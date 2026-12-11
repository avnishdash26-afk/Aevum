const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'blacklistcategory',
  aliases: [],
  execute: handlers.blacklistcategory,
};
