const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');

const PAGE_SIZE = 10;

function timestamp(ms) {
  if (!ms) return 'Unknown';

  return `<t:${Math.floor(ms / 1000)}:R>`;
}

function createPage(members, page) {
  const totalPages = Math.max(
    1,
    Math.ceil(members.length / PAGE_SIZE)
  );

  const start = page * PAGE_SIZE;
  const current = members.slice(
    start,
    start + PAGE_SIZE
  );

  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## Currently Timed Out\n> **${members.length}** member(s) are currently timed out.`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
    );

  if (!current.length) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        '> No members are currently timed out.'
      )
    );
  } else {
    const lines = current.map(
      (member, index) => {
        const expires =
          member.communicationDisabledUntilTimestamp;

        return (
          `**${start + index + 1}.** ${member} ` +
          `\`${member.user.tag}\`\n` +
          `> Ends: ${timestamp(expires)}`
        );
      }
    );

    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        lines.join('\n\n')
      )
    );
  }

  if (totalPages > 1) {
    container
      .addSeparatorComponents(
        new SeparatorBuilder()
      )
      .addActionRowComponents(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('mutedlist_previous')
            .setLabel('Previous')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === 0),

          new ButtonBuilder()
            .setCustomId('mutedlist_page')
            .setLabel(`${page + 1} / ${totalPages}`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(true),

          new ButtonBuilder()
            .setCustomId('mutedlist_next')
            .setLabel('Next')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page >= totalPages - 1)
        )
      );
  }

  return container;
}

module.exports = {
  name: 'mutedlist',

  aliases: ['timeouts', 'timedout'],

  async execute(message) {
    if (!message.guild) return;

    const members = await message.guild.members.fetch();

    const timedOut = [...members.values()]
      .filter(
        member =>
          member.communicationDisabledUntilTimestamp &&
          member.communicationDisabledUntilTimestamp >
            Date.now()
      )
      .sort(
        (a, b) =>
          a.communicationDisabledUntilTimestamp -
          b.communicationDisabledUntilTimestamp
      );

    let page = 0;

    const response = await message.reply({
      components: [
        createPage(timedOut, page),
      ],
      flags: MessageFlags.IsComponentsV2,
    });

    if (timedOut.length <= PAGE_SIZE) {
      return;
    }

    const collector =
      response.createMessageComponentCollector({
        time: 120000,
      });

    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        return interaction.reply({
          content: 'Only the command user can control these pages.',
          ephemeral: true,
        });
      }

      if (interaction.customId === 'mutedlist_previous') {
        page = Math.max(0, page - 1);
      }

      if (interaction.customId === 'mutedlist_next') {
        page = Math.min(
          Math.ceil(timedOut.length / PAGE_SIZE) - 1,
          page + 1
        );
      }

      await interaction.update({
        components: [
          createPage(timedOut, page),
        ],
        flags: MessageFlags.IsComponentsV2,
      });
    });

    collector.on('end', async () => {
      try {
        await response.edit({
          components: [
            createPage(timedOut, page),
          ],
          flags: MessageFlags.IsComponentsV2,
        });
      } catch {
        // Message may have been deleted.
      }
    });
  },
};