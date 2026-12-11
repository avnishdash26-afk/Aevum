const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'hug',
  aliases: [],
  source: 'nekos',
  endpoint: 'hug',
  verbPresent: 'hugs',
  verbBase: 'hug',
});
