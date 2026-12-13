const {
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { getMostActiveChannel } = require('../../systems/activityTracker');

const VERIFICATION_LEVELS = ['None', 'Low', 'Medium', 'High', 'Very High'];
const CONTENT_FILTER_LEVELS = ['Disabled', 'Members without roles', 'All members'];

function formatFeatures(features) {
  if (!features || features.length === 0) return 'None';
  return features
    .map(f => f.toLowerCase().split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' '))
    .join(', ');
}

async function buildContainer(guild, disabled = false) {
  await guild.fetch(); // refresh cached guild data (description, vanity, features, etc.)

  const owner = await guild.fetchOwner().catch(() => null);

  const channels = guild.channels.cache;
  const textCount = channels.filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement).size;
  const voiceCount = channels.filter(c => c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice).size;
  const categoryCount = channels.filter(c => c.type === ChannelType.GuildCategory).size;

  const roleCount = guild.roles.cache.size;

  const emojis = guild.emojis.cache;
  const staticEmojis = emojis.filter(e => !e.animated).size;
  const animatedEmojis = emojis.filter(e => e.animated).size;

  const humans = guild.members.cache.filter(m => !m.user.bot).size;
  const bots = guild.members.cache.filter(m => m.user.bot).size;

  const createdTimestamp = Math.floor(guild.createdTimestamp / 1000);

  const mostActive = getMostActiveChannel(guild.id);
  const mostActiveText = mostActive
    ? `<#${mostActive.channelId}> (${mostActive.count} messages)`
    : 'Not tracked yet';

  const afkChannel = guild.afkChannelId ? `<#${guild.afkChannelId}>` : 'Not set';
  const afkTimeoutMinutes = guild.afkTimeout ? Math.round(guild.afkTimeout / 60) : 0;

  const vanityLine = guild.vanityURLCode ? `discord.gg/${guild.vanityURLCode}` : 'None';

  const headerSection = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`- ${EMOJIS.crownGold} **${guild.name}**\n> ID: ${guild.id}`)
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
        `- ${EMOJIS.clock} **Overview**\n` +
        `> Owner: ${owner ? `${owner.user.tag} (${owner.id})` : 'Unknown'}\n` +
        `> Created: <t:${createdTimestamp}:D> • <t:${createdTimestamp}:R>\n` +
        `> Description: ${guild.description || 'None'}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Members**\n` +
        `> Total: **${guild.memberCount}** (Humans: ${humans} • Bots: ${bots})`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Structure**\n` +
        `> Text: ${textCount} • Voice: ${voiceCount} • Categories: ${categoryCount}\n` +
        `> Roles: ${roleCount}\n` +
        `> Emojis: ${staticEmojis} static, ${animatedEmojis} animated`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.heartFire} **Boosts**\n` +
        `> ${guild.premiumSubscriptionCount || 0} boosts (Level ${guild.premiumTier})`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.warn} **Safety**\n` +
        `> Verification: ${VERIFICATION_LEVELS[guild.verificationLevel] || 'Unknown'}\n` +
        `> Content Filter: ${CONTENT_FILTER_LEVELS[guild.explicitContentFilter] || 'Unknown'}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.vc} **Voice AFK**\n` +
        `> Channel: ${afkChannel} • Timeout: ${afkTimeoutMinutes}m`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Activity**\n` +
        `> Most Active Channel: ${mostActiveText}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Vanity URL**\n` +
        `> ${vanityLine}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.star} **Features**\n` +
        `> ${formatFeatures(guild.features)}`
      )
    );

  const bannerUrl = guild.bannerURL({ size: 2048 });
  if (bannerUrl) {
    container
      .addSeparatorComponents(new SeparatorBuilder())
      .addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder().setURL(bannerUrl)
        )
      );
  }

  container
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('serverinfo_refresh')
          .setLabel('Refresh')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled)
      )
    );

  return container;
}

module.exports = {
  name: 'serverinfo',
  aliases: ['si'],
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
