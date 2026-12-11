'use strict';
// !ganstyle: owner only. Shows or switches the picture style for the whole GAN network.
// The style applies to every server, because the bot makes the pictures once for all of them.
const config = require('../../config');
const { getGan } = require('../../systems/gan');
const { STYLES } = require('../../systems/gan/pictures');
const { getPrefix } = require('../../utils/prefixStore');

module.exports = {
  name: 'ganstyle',
  aliases: [],
  category: 'GAN',
  description: 'Owner only: shows or switches the picture style used for every GAN user, across all servers.',
  usage: '[thumbs | adventurer-neutral | bottts-neutral]',
  async execute(message, args) {
    if (message.author.id !== String(config.ownerId)) return message.reply('Only the owner can change the GAN picture style.');
    const gan = getGan();
    if (!gan) return message.reply('GAN is not running.');
    const prefix = message.guild ? getPrefix(message.guild.id) : '!';
    const choice = (args[0] || '').toLowerCase();
    const current = gan.pictures.getStyle();

    if (!choice) {
      return message.reply({
        content: [
          `Current GAN picture style: **${current}**`,
          'Switch with:',
          ...Object.keys(STYLES).map(s => `\`${prefix}ganstyle ${s}\``)
        ].join('\n'),
        allowedMentions: { parse: [] }
      });
    }
    if (!gan.pictures.setStyle(choice)) {
      return message.reply(`Choose one of: ${Object.keys(STYLES).map(s => `\`${s}\``).join(', ')}.`);
    }
    await gan.audit.record({ actor: message.author.id, action: 'ganstyle', style: choice });
    return message.reply({
      content: `GAN picture style is now **${choice}** for every server. New messages use it straight away. Messages already posted keep their picture until they are edited.`,
      allowedMentions: { parse: [] }
    });
  }
};
