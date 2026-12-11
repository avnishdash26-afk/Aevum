const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'cuddle',
  aliases: [],
  source: 'nekos',
  endpoint: 'cuddle',
  verbPresent: 'cuddles',
  verbBase: 'cuddle',
});
