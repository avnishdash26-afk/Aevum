const {
  ContainerBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');

const config = require('../../config');

module.exports = {
  name: 'invite',
  aliases: [],

  async execute(message) {
    const botName = message.client.user.username;

    const inviteUrl =
      `https://discord.com/oauth2/authorize?client_id=${config.clientId}&permissions=8&scope=bot%20applications.commands`;

    const inviteButton = new ButtonBuilder()
      .setLabel(`Add ${botName}`)
      .setEmoji('<:trexz_cat:1554423791373783110>')
      .setStyle(ButtonStyle.Link)
      .setURL(inviteUrl);

    const supportButton = new ButtonBuilder()
      .setLabel('Support Server')
      .setEmoji('<:links:1554423793886302288>')
      .setStyle(ButtonStyle.Link)
      .setURL(
        config.supportServerUrl || 'https://discord.com'
      )
      .setDisabled(!config.supportServerUrl);

    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)

      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- **Invite ${botName} to Your Server**\n` +
          `> Hey ${message.author}!\n` +
          `> Ready to invite **${botName}** to your server?`
        )
      )

      .addSeparatorComponents(
        new SeparatorBuilder()
      )

      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- **Add ${botName}:**\n` +
          `> Add ${botName} to your server and unlock powerful features!`
        )
      )

      .addActionRowComponents(
        new ActionRowBuilder().addComponents(
          inviteButton
        )
      )

      .addSeparatorComponents(
        new SeparatorBuilder()
      )

      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- **Need Support?**\n` +
          `> Join our support server for help and updates!`
        )
      )

      .addActionRowComponents(
        new ActionRowBuilder().addComponents(
          supportButton
        )
      )

      .addSeparatorComponents(
        new SeparatorBuilder()
      )

      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          '-# Developed by ydk.atom1c'
        )
      );

    await message.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: {
        users: []
      },
    });
  },
};