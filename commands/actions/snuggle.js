const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'snuggle',
  aliases: [],
  source: 'nekos',
  endpoint: 'cuddle',
  verbPresent: 'snuggles',
  verbBase: 'snuggle',
});
