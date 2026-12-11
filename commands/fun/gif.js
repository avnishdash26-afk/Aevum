'use strict';
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { searchGifs, pickRandom, GIF_CATEGORIES } = require('../../utils/gifApi');

const V2 = MessageFlags.IsComponentsV2;

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorPanel = (reason, detail) =>
  panel(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

function buildContainer(query, gifUrl, source, disabled = false) {
  return new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`- **${query}**`))
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(gifUrl))
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Source: ${source}`))
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('gif_shuffle')
          .setLabel('Shuffle')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled)
      )
    );
}

module.exports = {
  name: 'gif',
  aliases: [],
  async execute(message, args) {
    const query = args.join(' ').trim();

    // Bare command: usage panel with the reaction words
    if (!query) {
      return message.reply({
        components: [panel(
          `- ${EMOJIS.image} **GIF Usage**\n` +
          `> \`${config.prefix}gif <reaction>\` — e.g. \`${config.prefix}gif happy\`\n` +
          `> \`${config.prefix}gif <anime title or artist>\` — searches GIF titles\n\n` +
          `**Reactions**\n> ${GIF_CATEGORIES.join(', ')}`
        )],
        flags: V2,
        allowedMentions: { parse: [] }
      });
    }

    const entry = await searchGifs(query);
    if (!entry) {
      return message.reply({
        components: [errorPanel('No GIFs found', `Nothing matched **${query}**. Try a reaction like \`happy\`, \`dance\` or \`wave\`.`)],
        flags: V2,
        allowedMentions: { parse: [] }
      });
    }

    let currentUrl = pickRandom(entry);

    const sentMessage = await message.reply({
      components: [buildContainer(query, currentUrl, entry.source)],
      flags: V2,
      allowedMentions: { parse: [] }
    });

    const collector = sentMessage.createMessageComponentCollector({ time: 120000 });

    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({
          components: [errorPanel('Not your search', 'Only the person who searched can shuffle this.')],
          flags: V2 | MessageFlags.Ephemeral
        }).catch(() => {});
        return;
      }

      currentUrl = pickRandom(entry);
      await interaction.update({
        components: [buildContainer(query, currentUrl, entry.source)],
        flags: V2
      }).catch(() => {});
    });

    collector.on('end', async () => {
      await sentMessage.edit({
        components: [buildContainer(query, currentUrl, entry.source, true)],
        flags: V2
      }).catch(() => {});
    });
  }
};
