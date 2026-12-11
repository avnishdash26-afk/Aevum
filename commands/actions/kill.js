const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'kill',
  aliases: [],
  source: 'gifukai',
  endpoint: 'kill',
  verbPresent: 'kills',
  verbBase: 'kill',
});
