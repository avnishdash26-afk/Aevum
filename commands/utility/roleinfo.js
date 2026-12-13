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

function resolveRole(message, args) {
  const mentioned = message.mentions.roles.first();

  if (mentioned) {
    return mentioned;
  }

  const token = args.join(' ').trim();

  if (!token) {
    return null;
  }

  if (/^\d{15,20}$/.test(token)) {
    return message.guild.roles.cache.get(token) || null;
  }

  const lower = token.toLowerCase();

  const exactMatch = message.guild.roles.cache.find(
    role => role.name.toLowerCase() === lower
  );

  if (exactMatch) {
    return exactMatch;
  }

  return (
    message.guild.roles.cache.find(
      role => role.name.toLowerCase().includes(lower)
    ) || null
  );
}

function buildContainer(guild, role, disabled = false) {
  const memberCount = role.members.size;
  const totalRoles = guild.roles.cache.size;
  const createdTimestamp = Math.floor(role.createdTimestamp / 1000);

  const permsList = NOTABLE_PERMISSIONS
    .filter(([, flag]) => role.permissions.has(flag))
    .map(([label]) => label);

  const permsText = permsList.length > 0
    ? permsList.join(', ')
    : 'None';

  const iconUrl = role.iconURL({ size: 1024 });

  const headerText = new TextDisplayBuilder().setContent(
    `- ${EMOJIS.crown} **${role.name}**\n` +
    `> ${role} • ID: ${role.id}\n` +
    `> Color: \`${role.hexColor}\``
  );

  const container = new ContainerBuilder()
    .setAccentColor(role.color || config.embedColor);

  // SectionBuilder requires an accessory.
  // Roles without icons use a normal TextDisplay instead.
  if (iconUrl) {
    const headerSection = new SectionBuilder()
      .addTextDisplayComponents(headerText)
      .setThumbnailAccessory(
        new ThumbnailBuilder().setURL(iconUrl)
      );

    container.addSectionComponents(headerSection);
  } else {
    container.addTextDisplayComponents(headerText);
  }

  container
    .addSeparatorComponents(
      new SeparatorBuilder()
    )

    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.clock} **Details**\n` +
        `> Created: <t:${createdTimestamp}:D> • <t:${createdTimestamp}:R>\n` +
        `> Position: ${role.position} of ${totalRoles}\n` +
        `> Members: ${memberCount}`
      )
    )

    .addSeparatorComponents(
      new SeparatorBuilder()
    )

    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Flags**\n` +
        `> Hoisted: ${role.hoisted ? 'Yes' : 'No'} • Mentionable: ${role.mentionable ? 'Yes' : 'No'}\n` +
        `> Managed by Integration: ${role.managed ? 'Yes' : 'No'}`
      )
    )

    .addSeparatorComponents(
      new SeparatorBuilder()
    )

    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.tick} **Notable Permissions**\n` +
        `> ${permsText}`
      )
    )

    .addSeparatorComponents(
      new SeparatorBuilder()
    )

    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('roleinfo_refresh')
          .setLabel('Refresh')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled)
      )
    );

  return container;
}

module.exports = {
  name: 'roleinfo',
  aliases: ['ri'],

  async execute(message, args) {
    const role = resolveRole(message, args);

    if (!role) {
      await message.reply(
        'Usage: `!roleinfo <@role, role ID, or role name>`'
      );
      return;
    }

    const container = buildContainer(
      message.guild,
      role
    );

    const sentMessage = await message.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
    });

    const collector = sentMessage.createMessageComponentCollector({
      time: 60000,
    });

    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({
          content: 'Only the command author can use this button.',
          ephemeral: true,
        }).catch(() => {});

        return;
      }

      await interaction.deferUpdate().catch(() => {});

      const freshRole = message.guild.roles.cache.get(role.id);

      if (!freshRole) {
        await sentMessage.edit({
          content: '❌ That role no longer exists.',
          components: [],
        }).catch(() => {});

        collector.stop();
        return;
      }

      const newContainer = buildContainer(
        message.guild,
        freshRole
      );

      await sentMessage.edit({
        components: [newContainer],
        flags: MessageFlags.IsComponentsV2,
      }).catch(() => {});
    });

    collector.on('end', async () => {
      const freshRole =
        message.guild.roles.cache.get(role.id) || role;

      const disabledContainer = buildContainer(
        message.guild,
        freshRole,
        true
      );

      await sentMessage.edit({
        components: [disabledContainer],
        flags: MessageFlags.IsComponentsV2,
      }).catch(() => {});
    });
  },
};