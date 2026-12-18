const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

const ID_REGEX = /^\d{15,20}$/;

function isAnimatedHash(hash) {
  return Boolean(hash) && hash.startsWith('a_');
}

function toHex(colorInt) {
  if (colorInt === null || colorInt === undefined) return null;
  return `#${colorInt.toString(16).padStart(6, '0').toUpperCase()}`;
}

// Resolves what to show for a banner slot: an image, a plain accent color, or nothing
function resolveBannerDisplay(hash, urlFn, accentColor) {
  if (hash && urlFn) {
    return {
      type: 'image',
      url: urlFn({ size: 4096, extension: isAnimatedHash(hash) ? 'gif' : 'png' }),
    };
  }
  if (accentColor !== null && accentColor !== undefined) {
    return { type: 'color', color: accentColor };
  }
  return { type: 'none' };
}

function buildAvatarURL(user) {
  const hash = user.avatar;
  if (!hash) return user.displayAvatarURL({ size: 4096 });
  return user.avatarURL({ size: 4096, extension: isAnimatedHash(hash) ? 'gif' : 'png' });
}

function buildComponents(state, hasServerBanner, current, avatarUrl, disabled = false) {
  const toggleButton = new ButtonBuilder()
    .setCustomId('banner_toggle')
    .setLabel(state === 'global' ? 'Server' : 'Global')
    .setStyle(ButtonStyle.Primary)
    .setDisabled(disabled || !hasServerBanner);

  const openOriginalButton = new ButtonBuilder()
    .setLabel('Open Original')
    .setStyle(ButtonStyle.Link)
    .setURL(current.type === 'image' ? current.url : 'https://discord.com')
    .setDisabled(current.type !== 'image' || disabled);

  const avatarButton = new ButtonBuilder()
    .setLabel('Avatar')
    .setStyle(ButtonStyle.Link)
    .setURL(avatarUrl)
    .setDisabled(disabled);

  return new ActionRowBuilder().addComponents(toggleButton, openOriginalButton, avatarButton);
}

function buildEmbed(target, state, current) {
  const embed = new EmbedBuilder()
    .setFooter({ text: `${target.tag} • ${target.id}` });

  const titleBase = state === 'global' ? 'Global Banner' : 'Server Banner';

  if (current.type === 'image') {
    embed.setTitle(`${EMOJIS.image} ${titleBase}`);
    embed.setImage(current.url);
    embed.setColor(config.embedColor);
  } else if (current.type === 'color') {
    embed.setTitle(`${EMOJIS.image} ${titleBase} (Solid Color)`);
    embed.setDescription(`This user has a solid color banner set: **${toHex(current.color)}**`);
    embed.setColor(current.color);
  } else {
    embed.setTitle(`${EMOJIS.image} ${titleBase}`);
    embed.setDescription('This user has no banner set.');
    embed.setColor(config.embedColor);
  }

  return embed;
}

module.exports = {
  name: 'banner',
  aliases: ['bn'],
  async execute(message, args) {
    // ==================================
    // Resolve target user (mention > ID > self)
    // ==================================
    let target = message.mentions.users.first();

    if (!target) {
      const idArg = args.find(a => ID_REGEX.test(a));
      if (idArg) {
        target = await message.client.users.fetch(idArg).catch(() => null);
      }
    }

    if (!target) target = message.author;

    // Force fetch to get banner + accent color data (partial user objects omit both)
    target = await message.client.users.fetch(target.id, { force: true }).catch(() => target);

    const wantsServerFirst = args.some(a => a.toLowerCase() === 'server');

    // ==================================
    // Global banner (image or accent color)
    // ==================================
    const globalDisplay = resolveBannerDisplay(
      target.banner,
      opts => target.bannerURL(opts),
      target.accentColor
    );

    // ==================================
    // Server banner (per-guild member banner, image only)
    // ==================================
    let hasServerBanner = false;
    let serverDisplay = { type: 'none' };

    if (message.guild) {
      const member = await message.guild.members.fetch(target.id).catch(() => null);
      if (member && member.banner && typeof member.bannerURL === 'function') {
        hasServerBanner = true;
        serverDisplay = resolveBannerDisplay(member.banner, opts => member.bannerURL(opts), null);
      }
    }

    const avatarUrl = buildAvatarURL(target);

    // ==================================
    // Nothing at all set anywhere — clean fallback
    // ==================================
    if (globalDisplay.type === 'none' && !hasServerBanner) {
      const embed = buildEmbed(target, 'global', globalDisplay);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel('Avatar').setStyle(ButtonStyle.Link).setURL(avatarUrl)
      );
      await message.reply({ embeds: [embed], components: [row] });
      return;
    }

    // ==================================
    // Initial state
    // ==================================
    let state = 'global';
    let current = globalDisplay;

    if (wantsServerFirst && hasServerBanner) {
      state = 'server';
      current = serverDisplay;
    }

    const embed = buildEmbed(target, state, current);
    const components = [buildComponents(state, hasServerBanner, current, avatarUrl)];

    const sentMessage = await message.reply({ embeds: [embed], components });

    if (!hasServerBanner) return; // nothing to toggle to, skip collector

    const collector = sentMessage.createMessageComponentCollector({ time: 60000 });

    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({ content: 'Only the command author can use this button.', ephemeral: true });
        return;
      }

      state = state === 'global' ? 'server' : 'global';
      current = state === 'global' ? globalDisplay : serverDisplay;

      const newEmbed = buildEmbed(target, state, current);
      const newComponents = [buildComponents(state, hasServerBanner, current, avatarUrl)];

      await interaction.update({ embeds: [newEmbed], components: newComponents });
    });

    collector.on('end', async () => {
      const disabledComponents = [buildComponents(state, hasServerBanner, current, avatarUrl, true)];
      await sentMessage.edit({ components: disabledComponents }).catch(() => {});
    });
  },
};
