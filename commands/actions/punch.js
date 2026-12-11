const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'punch',
  aliases: [],
  source: 'nekos',
  endpoint: 'punch',
  verbPresent: 'punches',
  verbBase: 'punch',
});
