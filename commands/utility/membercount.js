const {
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const config = require('../../config');
const { recordSnapshot, getGrowth } = require('../../systems/memberCountTracker');

const DAY_MS = 86400000;

function formatGrowth(growth) {
  if (!growth.hasData) return 'N/A';
  if (growth.value > 0) return `+${growth.value}`;
  if (growth.value < 0) return `${growth.value}`;
  return '±0';
}

async function gatherStats(guild) {
  // Ensure full member cache (needs GuildMembers privileged intent)
  const members = await guild.members.fetch();

  let humans = 0;
  let bots = 0;
  let online = 0;
  let idle = 0;
  let dnd = 0;
  let offline = 0;
  let joinedToday = 0;
  let joinedThisWeek = 0;
  let joinedThisMonth = 0;

  const now = Date.now();

  for (const member of members.values()) {
    if (member.user.bot) bots++;
    else humans++;

    const status = member.presence?.status || 'offline';
    if (status === 'online') online++;
    else if (status === 'idle') idle++;
    else if (status === 'dnd') dnd++;
    else offline++;

    const joinedAt = member.joinedTimestamp;
    if (joinedAt) {
      const age = now - joinedAt;
      if (age <= DAY_MS) joinedToday++;
      if (age <= DAY_MS * 7) joinedThisWeek++;
      if (age <= DAY_MS * 30) joinedThisMonth++;
    }
  }

  return {
    total: guild.memberCount,
    humans,
    bots,
    online,
    idle,
    dnd,
    offline,
    joinedToday,
    joinedThisWeek,
    joinedThisMonth,
  };
}

async function buildContainer(guild, disabled = false) {
  const stats = await gatherStats(guild);
  recordSnapshot(guild.id, stats.total);

  const growthDay = getGrowth(guild.id, stats.total, 1);
  const growthWeek = getGrowth(guild.id, stats.total, 7);
  const growthMonth = getGrowth(guild.id, stats.total, 30);

  const headerSection = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`- **${guild.name} — Member Count**`)
    )
    .setThumbnailAccessory(
      new ThumbnailBuilder().setURL(guild.iconURL({ size: 1024 }) || guild.client.user.displayAvatarURL())
    );

  const container = new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addSectionComponents(headerSection)
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Members**\n` +
        `> Total: **${stats.total}**\n` +
        `> Humans: **${stats.humans}** • Bots: **${stats.bots}**`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Presence**\n` +
        `> Online: **${stats.online}** • Idle: **${stats.idle}** • DND: **${stats.dnd}** • Offline: **${stats.offline}**`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Joins**\n` +
        `> Today: **${stats.joinedToday}** • This week: **${stats.joinedThisWeek}** • This month: **${stats.joinedThisMonth}**`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Growth**\n` +
        `> Day: **${formatGrowth(growthDay)}** • Week: **${formatGrowth(growthWeek)}** • Month: **${formatGrowth(growthMonth)}**`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('membercount_refresh')
          .setLabel('Refresh')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled)
      )
    );

  return container;
}

module.exports = {
  name: 'membercount',
  aliases: ['mc'],
  async execute(message) {
    const container = await buildContainer(message.guild);

    const sentMessage = await message.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
    });

    const collector = sentMessage.createMessageComponentCollector({ time: 60000 });

    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({ content: 'Only the command author can use this button.', ephemeral: true });
        return;
      }

      await interaction.deferUpdate();
      const newContainer = await buildContainer(message.guild);
      await sentMessage.edit({ components: [newContainer], flags: MessageFlags.IsComponentsV2 });
    });

    collector.on('end', async () => {
      const disabledContainer = await buildContainer(message.guild, true);
      await sentMessage.edit({ components: [disabledContainer], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
    });
  },
};
