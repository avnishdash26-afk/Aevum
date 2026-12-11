const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'highfive',
  aliases: [],
  source: 'nekos',
  endpoint: 'highfive',
  verbPresent: 'high-fives',
  verbBase: 'high-five',
});
