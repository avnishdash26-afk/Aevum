const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'slap',
  aliases: [],
  source: 'nekos',
  endpoint: 'slap',
  verbPresent: 'slaps',
  verbBase: 'slap',
});
