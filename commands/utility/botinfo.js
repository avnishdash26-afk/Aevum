const {
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  version: djsVersion,
  MessageFlags,
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

function formatUptime(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  parts.push(`${secs}s`);

  return parts.join(' ');
}

function formatBytes(bytes) {
  const mb = bytes / 1024 / 1024;
  return `${mb.toFixed(1)} MB`;
}

function buildContainer(client) {
  const bot = client.user;

  const serverCount = client.guilds.cache.size;
  const totalUsers = client.guilds.cache.reduce((sum, g) => sum + (g.memberCount || 0), 0);
  const uniqueCommands = new Set(client.commands.values()).size;

  const memoryUsage = formatBytes(process.memoryUsage().rss);
  const cpuUsage = process.cpuUsage();
  const cpuPercent = (((cpuUsage.user + cpuUsage.system) / 1000 / process.uptime()) || 0).toFixed(2);

  const createdTimestamp = Math.floor(bot.createdTimestamp / 1000);

  const headerSection = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`- ${EMOJIS.bot} **${bot.username}**\n> ID: ${bot.id}`)
    )
    .setThumbnailAccessory(
      new ThumbnailBuilder().setURL(bot.displayAvatarURL({ size: 1024 }))
    );

  const container = new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addSectionComponents(headerSection)
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.clock} **Overview**\n` +
        `> Created: <t:${createdTimestamp}:D> • <t:${createdTimestamp}:R>\n` +
        `> Owner: ${config.ownerId ? `<@${config.ownerId}>` : 'Not set'}\n` +
        `> Prefix: \`${config.prefix}\``
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Reach**\n` +
        `> Servers: **${serverCount}** • Users: **${totalUsers}**\n` +
        `> Commands Loaded: **${uniqueCommands}**`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Performance**\n` +
        `> Uptime: ${formatUptime(process.uptime())}\n` +
        `> Memory: ${memoryUsage} • CPU: ${cpuPercent}%`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- **Runtime**\n` +
        `> Node.js: ${process.version}\n` +
        `> discord.js: v${djsVersion}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Invite')
          .setStyle(ButtonStyle.Link)
          .setURL(`https://discord.com/oauth2/authorize?client_id=${config.clientId}&permissions=8&scope=bot%20applications.commands`),
        new ButtonBuilder()
          .setLabel('Support Server')
          .setStyle(ButtonStyle.Link)
          .setURL(config.supportServerUrl || 'https://discord.com')
          .setDisabled(!config.supportServerUrl)
      )
    );

  return container;
}

module.exports = {
  name: 'botinfo',
  aliases: ['bi', 'about'],
  async execute(message) {
    const container = buildContainer(message.client);

    await message.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
    });
  },
};
