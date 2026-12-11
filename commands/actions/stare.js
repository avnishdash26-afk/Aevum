const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'stare',
  aliases: [],
  source: 'nekos',
  endpoint: 'stare',
  verbPresent: 'stares at',
  verbBase: 'stare at',
});
