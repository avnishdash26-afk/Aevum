const {
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const config = require('../../config');

module.exports = {
  name: 'servericon',
  aliases: ['guildicon', 'sicon'],
  async execute(message) {
    const guild = message.guild;
    const iconUrl = guild.iconURL({ size: 4096 });

    if (!iconUrl) {
      await message.reply('This server has no icon set.');
      return;
    }

    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`- **${guild.name}**`))
      .addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(iconUrl))
      )
      .addActionRowComponents(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Open Original').setStyle(ButtonStyle.Link).setURL(iconUrl)
        )
      );

    await message.reply({ components: [container], flags: MessageFlags.IsComponentsV2 });
  },
};
