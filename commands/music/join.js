const { ContainerBuilder, TextDisplayBuilder, MessageFlags } = require('discord.js');
const config = require('../../config');
const { connectToVoice, getQueue } = require('../../systems/musicManager');

module.exports = {
  name: 'join',
  aliases: ['connect'],
  async execute(message) {
    const voiceChannel = message.member.voice.channel;
    if (!voiceChannel) {
      await message.reply('You need to be in a voice channel first.');
      return;
    }

    const permissions = voiceChannel.permissionsFor(message.client.user);
    if (!permissions.has('Connect') || !permissions.has('Speak')) {
      await message.reply('I need **Connect** and **Speak** permissions in that voice channel.');
      return;
    }

    const existing = getQueue(message.guild.id);
    if (existing?.connection) {
      await message.reply('I\'m already connected to a voice channel here.');
      return;
    }

    try {
      await connectToVoice(message.guild.id, voiceChannel);
    } catch (error) {
      console.error('❌ Failed to join voice channel:', error.message);
      await message.reply('❌ Failed to join that voice channel.');
      return;
    }

    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`- **Joined** <#${voiceChannel.id}>`)
      );

    await message.reply({ components: [container], flags: MessageFlags.IsComponentsV2 });
  },
};
