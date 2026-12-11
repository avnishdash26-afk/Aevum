const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'unblacklistcategory',
  aliases: [],
  execute: handlers.unblacklistcategory,
};
