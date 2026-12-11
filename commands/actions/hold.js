const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'hold',
  aliases: [],
  source: 'nekos',
  endpoint: 'handhold',
  verbPresent: 'holds',
  verbBase: 'hold',
});
