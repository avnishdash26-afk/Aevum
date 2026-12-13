const {
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField,
  MessageFlags,
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { getUserMessageCount } = require('../../systems/activityTracker');

const ID_REGEX = /^\d{15,20}$/;

const NOTABLE_PERMISSIONS = [
  ['Administrator', PermissionsBitField.Flags.Administrator],
  ['Manage Server', PermissionsBitField.Flags.ManageGuild],
  ['Manage Roles', PermissionsBitField.Flags.ManageRoles],
  ['Manage Channels', PermissionsBitField.Flags.ManageChannels],
  ['Manage Messages', PermissionsBitField.Flags.ManageMessages],
  ['Manage Nicknames', PermissionsBitField.Flags.ManageNicknames],
  ['Manage Webhooks', PermissionsBitField.Flags.ManageWebhooks],
  ['Kick Members', PermissionsBitField.Flags.KickMembers],
  ['Ban Members', PermissionsBitField.Flags.BanMembers],
  ['Timeout Members', PermissionsBitField.Flags.ModerateMembers],
  ['Mention Everyone', PermissionsBitField.Flags.MentionEveryone],
];

const FLAG_LABELS = {
  Staff: 'Discord Staff',
  Partner: 'Partner',
  Hypesquad: 'HypeSquad Events',
  BugHunterLevel1: 'Bug Hunter',
  BugHunterLevel2: 'Bug Hunter (Gold)',
  HypeSquadOnlineHouse1: 'HypeSquad Bravery',
  HypeSquadOnlineHouse2: 'HypeSquad Brilliance',
  HypeSquadOnlineHouse3: 'HypeSquad Balance',
  PremiumEarlySupporter: 'Early Supporter',
  VerifiedDeveloper: 'Early Verified Bot Developer',
  CertifiedModerator: 'Certified Moderator',
  ActiveDeveloper: 'Active Developer',
};

function formatBadges(user) {
  const flags = user.flags?.toArray() || [];
  if (flags.length === 0) return 'None';
  return flags.map(f => FLAG_LABELS[f] || f).join(', ');
}

async function buildContainer(message, target, disabled = false) {
  const member = await message.guild.members.fetch(target.id).catch(() => null);

  const accentColor = member && member.displayHexColor && member.displayHexColor !== '#000000'
    ? parseInt(member.displayHexColor.replace('#', ''), 16)
    : config.embedColor;

  const createdTimestamp = Math.floor(target.createdTimestamp / 1000);

  let joinedLine = 'Not in this server';
  if (member?.joinedTimestamp) {
    const joinedTimestamp = Math.floor(member.joinedTimestamp / 1000);

    // Join position among cached members
    const sorted = [...message.guild.members.cache.values()]
      .filter(m => m.joinedTimestamp)
      .sort((a, b) => a.joinedTimestamp - b.joinedTimestamp);
    const position = sorted.findIndex(m => m.id === member.id) + 1;

    joinedLine = `<t:${joinedTimestamp}:D> • <t:${joinedTimestamp}:R>${position ? ` (${position}${ordinalSuffix(position)} to join)` : ''}`;
  }

  const roles = member
    ? member.roles.cache.filter(r => r.id !== message.guild.id).sort((a, b) => b.position - a.position)
    : null;
  const roleCount = roles ? roles.size : 0;
  const roleList = roles && roleCount > 0
    ? [...roles.values()].slice(0, 10).map(r => `<@&${r.id}>`).join(', ') + (roleCount > 10 ? ` +${roleCount - 10} more` : '')
    : 'None';

  const boostLine = member?.premiumSinceTimestamp
    ? `Boosting since <t:${Math.floor(member.premiumSinceTimestamp / 1000)}:R>`
    : 'Not boosting';

  const permsList = member
    ? NOTABLE_PERMISSIONS.filter(([, flag]) => member.permissions.has(flag)).map(([label]) => label)
    : [];
  const permsText = permsList.length > 0 ? permsList.join(', ') : 'None';

  const presenceStatus = member?.presence?.status
    ? member.presence.status.charAt(0).toUpperCase() + member.presence.status.slice(1)
    : 'Offline';

  const voiceLine = member?.voice?.channel ? `<#${member.voice.channel.id}>` : 'Not in a voice channel';

  const timeoutLine = member?.communicationDisabledUntilTimestamp && member.communicationDisabledUntilTimestamp > Date.now()
    ? `Timed out until <t:${Math.floor(member.communicationDisabledUntilTimestamp / 1000)}:R>`
    : 'Not timed out';

  const messageCount = getUserMessageCount(message.guild.id, target.id);

  const badges = formatBadges(target);

  const headerSection = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.staff} **${target.tag}**${target.bot ? ' 🤖' : ''}\n` +
        `> ${target} • ID: ${target.id}` +
        (member?.nickname ? `\n> Nickname: ${member.nickname}` : '')
      )
    )
    .setThumbnailAccessory(
      new ThumbnailBuilder().setURL(target.displayAvatarURL({ size: 1024 }))
    );

  const container = new ContainerBuilder()
    .setAccentColor(accentColor)
    .addSectionComponents(headerSection)
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.clock} **Dates**\n` +
        `> Account Created: <t:${createdTimestamp}:D> • <t:${createdTimestamp}:R>\n` +
        `> Joined Server: ${joinedLine}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.crown} **Roles (${roleCount})**\n` +
        `> ${roleList}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.heartFire} **Boost Status**\n` +
        `> ${boostLine}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.tick} **Key Permissions**\n` +
        `> ${permsText}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Presence**\n` +
        `> Status: ${presenceStatus}\n` +
        `> Voice: ${voiceLine}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.warn} **Moderation**\n` +
        `> ${timeoutLine}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Activity**\n` +
        `> Messages Tracked: ${messageCount}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.star} **Badges**\n` +
        `> ${badges}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('userinfo_refresh')
          .setLabel('Refresh')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled)
      )
    );

  return container;
}

function ordinalSuffix(n) {
  const j = n % 10, k = n % 100;
  if (j === 1 && k !== 11) return 'st';
  if (j === 2 && k !== 12) return 'nd';
  if (j === 3 && k !== 13) return 'rd';
  return 'th';
}

module.exports = {
  name: 'userinfo',
  aliases: ['ui', 'whois'],
  async execute(message, args) {
    let target = message.mentions.users.first();

    if (!target) {
      const idArg = args.find(a => ID_REGEX.test(a));
      if (idArg) {
        target = await message.client.users.fetch(idArg).catch(() => null);
      }
    }

    if (!target) target = message.author;

    target = await message.client.users.fetch(target.id, { force: true }).catch(() => target);

    const container = await buildContainer(message, target);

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
      const newContainer = await buildContainer(message, target);
      await sentMessage.edit({ components: [newContainer], flags: MessageFlags.IsComponentsV2 });
    });

    collector.on('end', async () => {
      const disabledContainer = await buildContainer(message, target, true);
      await sentMessage.edit({ components: [disabledContainer], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
    });
  },
};
