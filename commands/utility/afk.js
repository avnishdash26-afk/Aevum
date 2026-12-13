const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');

const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { setAfk } = require('../../systems/afkManager');

module.exports = {
  name: 'afk',
  aliases: ['away'],

  async execute(message, args) {
    const reason =
      args.length > 0
        ? args.join(' ')
        : null;

    // ASK AFK SCOPE

    const askContainer = new ContainerBuilder()
      .setAccentColor(config.embedColor)

      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `${EMOJIS.moon} **Would you like to be AFK in this server or all servers?**`
        )
      )

      .addSeparatorComponents(
        new SeparatorBuilder()
      )

      .addActionRowComponents(
        new ActionRowBuilder().addComponents(

          new ButtonBuilder()
            .setCustomId('afk_scope_server')
            .setLabel('This Server Only')
            .setStyle(ButtonStyle.Primary),

          new ButtonBuilder()
            .setCustomId('afk_scope_global')
            .setLabel('All Servers')
            .setStyle(ButtonStyle.Secondary)
        )
      );

    // SEND PROMPT AS A REPLY

    const promptMessage =
      await message.reply({
        components: [askContainer],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: {
          users: []
        }
      });

    // BUTTON COLLECTOR

    const collector =
      promptMessage.createMessageComponentCollector({
        filter: interaction =>
          interaction.user.id === message.author.id,

        time: 20000,

        max: 1
      });

    // BUTTON CLICK

    collector.on(
      'collect',
      async interaction => {

        const scope =
          interaction.customId ===
          'afk_scope_server'
            ? 'server'
            : 'global';

        const guildId =
          scope === 'server'
            ? message.guild.id
            : null;

        setAfk(
          message.author.id,
          reason,
          scope,
          guildId
        );

        const resultContainer =
          new ContainerBuilder()
            .setAccentColor(
              config.embedColor
            )

            .addTextDisplayComponents(
              new TextDisplayBuilder().setContent(
                `${EMOJIS.moon} ${message.author} is now AFK ${
                  scope === 'server'
                    ? 'in this server'
                    : 'Globally'
                }.\n\n` +
                `> **Reason:** ${
                  reason || 'I am AFK'
                }`
              )
            );

        await interaction.update({
          components: [resultContainer],
          flags: MessageFlags.IsComponentsV2,
          allowedMentions: {
            users: []
          }
        });
      }
    );

    // TIMEOUT

    collector.on(
      'end',
      async collected => {

        if (collected.size !== 0) {
          return;
        }

        const timeoutContainer =
          new ContainerBuilder()
            .setAccentColor(
              config.embedColor
            )

            .addTextDisplayComponents(
              new TextDisplayBuilder().setContent(
                `> ${message.author} Looks like you fell asleep! <a:zzz:1554425016660140122> You didn't set AFK.`
              )
            );

        await promptMessage
          .edit({
            components: [timeoutContainer],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: {
              users: []
            }
          })
          .catch(() => {});
      }
    );
  },
};