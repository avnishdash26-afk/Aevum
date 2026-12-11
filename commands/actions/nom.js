const { createActionCommand } = require('../../utils/actionCommand');

module.exports = createActionCommand({
  name: 'nom',
  aliases: [],
  source: 'nekos',
  endpoint: 'nom',
  verbPresent: 'noms on',
  verbBase: 'nom',
});
