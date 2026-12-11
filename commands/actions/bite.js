const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'bite',
  aliases: [],
  source: 'nekos',
  endpoint: 'bite',
  verbPresent: 'bites',
  verbBase: 'bite',
});
