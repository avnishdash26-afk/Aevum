const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'boop',
  aliases: [],
  source: 'nekos',
  endpoint: 'poke',
  verbPresent: 'boops',
  verbBase: 'boop',
});
