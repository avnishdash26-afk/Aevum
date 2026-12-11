const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'handholding',
  aliases: ['handhold'],
  source: 'nekos',
  endpoint: 'handhold',
  verbPresent: 'holds hands with',
  verbBase: 'hold hands with',
});
