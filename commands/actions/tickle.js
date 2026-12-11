const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'tickle',
  aliases: [],
  source: 'nekos',
  endpoint: 'tickle',
  verbPresent: 'tickles',
  verbBase: 'tickle',
});
