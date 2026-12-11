const { ContainerBuilder, TextDisplayBuilder, MessageFlags } = require('discord.js');
const config = require('../../config');
const { getQueue, stopQueue } = require('../../systems/musicManager');

module.exports = {
  name: 'leave',
  aliases: ['disconnect'],
  async execute(message) {
    const queue = getQueue(message.guild.id);

    if (!queue || !queue.connection) {
      await message.reply('I\'m not connected to a voice channel here.');
      return;
    }

    stopQueue(message.guild.id);

    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent('- **Disconnected** — queue cleared')
      );

    await message.reply({ components: [container], flags: MessageFlags.IsComponentsV2 });
  },
};
