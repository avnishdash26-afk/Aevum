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
  name: 'guildbanner',
  aliases: ['serverbanner'],
  async execute(message) {
    const guild = message.guild;
    const bannerUrl = guild.bannerURL({ size: 4096 });

    if (!bannerUrl) {
      await message.reply('This server has no banner set.');
      return;
    }

    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`- **${guild.name}**`))
      .addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(bannerUrl))
      )
      .addActionRowComponents(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setLabel('Open Original').setStyle(ButtonStyle.Link).setURL(bannerUrl)
        )
      );

    await message.reply({ components: [container], flags: MessageFlags.IsComponentsV2 });
  },
};
