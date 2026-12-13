'use strict';
const config = require('../../config');
const { panel, V2 } = require('../../systems/premiumInteractions');
module.exports = {
  name: 'help', aliases: ['commands'],
  async execute(message) {
    const p = config.prefix;
    const text = [
      '## Command Help',
      p + 'math <expression> — Premium maths calculator and learning centre.',
      p + 'enablepremium <duration> — bot-owner Premium activation/extension command.',
      p + 'redeempremium <duration> — start a private Premium activation request if eligible.',
      p + 'ownerhelp — bot-owner-only private command help.',
      '',
      'Use the prefix configured for this bot. Private owner management commands are not listed here.'
    ].join('\n');
    return message.reply({ components: [panel(text)], flags: V2, allowedMentions: { parse: [] } });
  }
};
