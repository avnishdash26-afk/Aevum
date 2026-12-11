const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'wave',
  aliases: [],
  source: 'nekos',
  endpoint: 'wave',
  verbPresent: 'waves at',
  verbBase: 'wave at',
});
