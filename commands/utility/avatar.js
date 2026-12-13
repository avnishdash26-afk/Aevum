'use strict';
// !av: shows a user's global avatar, or server avatar, in a Components V2 card.
// Buttons: Static and GIF (open the image), the Server/Global toggle, and Banner.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');

const ID_REGEX = /^\d{15,20}$/;
const SIZE = 4096;
const COLLECT_MS = 60 * 1000;

const isAnimated = hash => Boolean(hash) && hash.startsWith('a_');

// The image address for an entity in a given format. Falls back to the default avatar.
function urlFor(entity, extension) {
  return entity.avatarURL({ size: SIZE, extension }) || entity.displayAvatarURL({ size: SIZE, extension });
}

// Builds the card for the current view: the image, the title and the buttons.
function buildView({ target, state, globalView, serverView, bannerUrl, disabled = false }) {
  const view = state === 'server' ? serverView : globalView;
  const name = target.displayName ?? target.username;
  const label = `${name}'s ${state === 'server' ? 'Server' : 'Global'} Avatar`;

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Static')
      .setStyle(ButtonStyle.Link)
      .setURL(view.staticUrl)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setLabel('GIF')
      .setStyle(ButtonStyle.Link)
      .setURL(view.gifUrl || 'https://discord.com')
      .setDisabled(disabled || !view.gifUrl),
    new ButtonBuilder()
      .setCustomId('avatar_toggle')
      .setLabel(state === 'server' ? 'Global Avatar' : 'Server Avatar')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled || !serverView.url),
    new ButtonBuilder()
      .setLabel('Banner')
      .setStyle(ButtonStyle.Link)
      .setURL(bannerUrl || 'https://discord.com')
      .setDisabled(disabled || !bannerUrl)
  );

  return new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${label}**`))
    .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(view.url)))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${target.username} · ${target.id}`))
    .addActionRowComponents(row);
}

module.exports = {
  name: 'avatar',
  aliases: ['av'],
  category: 'Utility',
  description: 'Shows a user\'s avatar and server avatar, with Static, GIF and Banner buttons.',
  usage: '[@user or user ID] [server]',
  async execute(message, args) {
    // The person: mention, then user ID, then the author
    let target = message.mentions.users.first();
    if (!target) {
      const idArg = args.find(a => ID_REGEX.test(a));
      if (idArg) target = await message.client.users.fetch(idArg).catch(() => null);
    }
    if (!target) target = message.author;
    target = await message.client.users.fetch(target.id, { force: true }).catch(() => target);

    // Global avatar: the image, its static copy and its GIF copy (only if animated)
    const globalView = {
      url: urlFor(target, isAnimated(target.avatar) ? 'gif' : 'png'),
      staticUrl: urlFor(target, 'png'),
      gifUrl: isAnimated(target.avatar) ? urlFor(target, 'gif') : null
    };

    // Server avatar, if this person has one in this server
    let serverView = { url: null, staticUrl: null, gifUrl: null };
    if (message.guild) {
      const member = await message.guild.members.fetch(target.id).catch(() => null);
      if (member?.avatar) {
        serverView = {
          url: member.avatarURL({ size: SIZE, extension: isAnimated(member.avatar) ? 'gif' : 'png' }),
          staticUrl: member.avatarURL({ size: SIZE, extension: 'png' }),
          gifUrl: isAnimated(member.avatar) ? member.avatarURL({ size: SIZE, extension: 'gif' }) : null
        };
      }
    }

    const bannerUrl = target.banner
      ? target.bannerURL({ size: SIZE, extension: isAnimated(target.banner) ? 'gif' : 'png' })
      : null;

    // Start on the server avatar when asked for it and it exists
    let state = args.some(a => a.toLowerCase() === 'server') && serverView.url ? 'server' : 'global';
    const show = (disabled = false) => buildView({ target, state, globalView, serverView, bannerUrl, disabled });

    const sent = await message.reply({ components: [show()], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    if (!serverView.url) return;

    const collector = sent.createMessageComponentCollector({ time: COLLECT_MS });
    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({ content: 'Only the person who ran this command can use these buttons.', flags: MessageFlags.Ephemeral });
        return;
      }
      if (interaction.customId !== 'avatar_toggle') return;
      state = state === 'global' ? 'server' : 'global';
      await interaction.update({ components: [show()], flags: MessageFlags.IsComponentsV2 });
    });
    collector.on('end', () => {
      sent.edit({ components: [show(true)], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
    });
  }
};
