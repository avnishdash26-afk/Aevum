const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'greet',
  aliases: [],
  source: 'nekos',
  endpoint: 'wave',
  verbPresent: 'greets',
  verbBase: 'greet',
});
