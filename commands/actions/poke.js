const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'poke',
  aliases: [],
  source: 'nekos',
  endpoint: 'poke',
  verbPresent: 'pokes',
  verbBase: 'poke',
});
