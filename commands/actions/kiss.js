const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'kiss',
  aliases: [],
  source: 'nekos',
  endpoint: 'kiss',
  verbPresent: 'kisses',
  verbBase: 'kiss',
});
