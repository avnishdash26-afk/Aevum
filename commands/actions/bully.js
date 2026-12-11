const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'bully',
  aliases: [],
  source: 'gifukai',
  endpoint: 'bonk',
  verbPresent: 'bullies',
  verbBase: 'bully',
});
