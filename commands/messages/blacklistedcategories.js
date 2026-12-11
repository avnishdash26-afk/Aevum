const { handlers } = require('../../systems/messageCommands');

module.exports = {
  name: 'blacklistedcategories',
  aliases: [],
  execute: handlers.blacklistedcategories,
};
