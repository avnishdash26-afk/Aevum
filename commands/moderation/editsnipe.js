'use strict';
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, PermissionsBitField, SectionBuilder, SeparatorBuilder, TextDisplayBuilder, ThumbnailBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const editStore = require('../../utils/editSnipeStore');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };
const LIST_SIZE = 25;
const COLLECT_MS = 120000;
const MAX_SHOWN = 900;

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usageCard = () =>
  card(
    `- ${EMOJIS.dev} **Edit snipe**\n` +
    `> \`${config.prefix}editsnipe\` — the last edit here, with the text before and after\n` +
    `> \`${config.prefix}editsnipe <number>\` — an older edit, up to ${editStore.MAX_PER_CHANNEL} back\n` +
    `> \`${config.prefix}editsnipe @user\` — only that person's edits\n` +
    `> \`${config.prefix}editsnipe list\` — the last ${LIST_SIZE} edits on one page\n` +
    `> \`${config.prefix}editsnipe clear\` — remove the saved edits for this channel`
  );

const shorten = text => (text || '').slice(0, MAX_SHOWN) || '_(empty)_';

// One edit: the text before and after (changed words highlighted), times, and a jump link
function editContainer(entries, index, disabled = false, msgId = '') {
  const e = entries[index];
  const highlighted = editStore.highlight(e.before, e.after);
  const sent = Math.floor(e.sentAt / 1000);
  const edited = Math.floor(e.editedAt / 1000);
  const links = e.attachments.filter(file => !file.image).map(file => `[${file.name}](${file.url})`);

  const text =
    `${EMOJIS.arrow} **User:** \`${e.authorName}\` • \`#${index + 1}\` of ${entries.length}\n` +
    `${EMOJIS.bSparkle} **Before:** ${shorten(highlighted.before)}\n` +
    `${EMOJIS.bSparkle} **After:** ${shorten(highlighted.after)}\n` +
    `${EMOJIS.bSparkle} **Sent:** <t:${sent}:F> • <t:${sent}:R>\n` +
    `${EMOJIS.bSparkle} **Edited:** <t:${edited}:F> • <t:${edited}:R>\n` +
    `${EMOJIS.bSparkle} **Jump:** [Open message](${e.url})` +
    (links.length ? `\n${links.join('\n')}` : '');

  const container = new ContainerBuilder().setAccentColor(config.embedColor);
  container.addSectionComponents(
    new SectionBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(e.avatarUrl))
  );

  const images = e.attachments.filter(file => file.image);
  if (images.length) {
    const gallery = new MediaGalleryBuilder();
    for (const image of images.slice(0, 10)) gallery.addItems(new MediaGalleryItemBuilder().setURL(image.url));
    container.addMediaGalleryComponents(gallery);
  }

  if (entries.length > 1) {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`es_older:${msgId}`)
          .setLabel('Older')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled || index >= entries.length - 1),
        new ButtonBuilder()
          .setCustomId(`es_newer:${msgId}`)
          .setLabel('Newer')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled || index <= 0)
      )
    );
  }
  return container;
}

// The latest edit in full, then up to 25 edits in one list, all on one page
function listContainer(entries) {
  const latest = editContainer(entries, 0);
  const lines = entries.slice(0, LIST_SIZE).map((e, i) => {
    const preview = (e.after || '(empty)').replace(/\n/g, ' ').slice(0, 80);
    return `> **${i + 1}.** ${e.authorName} · <t:${Math.floor(e.editedAt / 1000)}:R>\n> ${preview}`;
  });
  latest.addSeparatorComponents(new SeparatorBuilder());
  latest.addTextDisplayComponents(new TextDisplayBuilder().setContent(`- ${EMOJIS.dev} **Recent edits** (${Math.min(entries.length, LIST_SIZE)} of ${entries.length})\n${lines.join('\n')}`));
  return latest;
}

module.exports = {
  name: 'editsnipe',
  aliases: [],
  async execute(message, args) {
    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'Edit snipe only works in a server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
      return message.reply({ components: [errorCard('Permission required', `<@${message.author.id}> needs Manage Messages to use edit snipe.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const lower = args.map(a => a.toLowerCase());

    if (lower[0] === 'clear') {
      const removed = editStore.list(message.channel.id).length;
      editStore.clear(message.channel.id);
      return message.reply({ components: [card(`- ${EMOJIS.tick} **Edit history cleared**\n> ${removed} saved edit(s) were removed from this channel.`, 0x57F287)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const mentioned = message.mentions.users.first();
    let entries = editStore.list(message.channel.id);
    if (mentioned) entries = entries.filter(e => e.authorId === String(mentioned.id));

    if (entries.length === 0) {
      const text = mentioned
        ? `No recent edits by <@${mentioned.id}> in this channel.`
        : 'Nothing has been edited here recently.';
      return message.reply({ components: [card(`- ${EMOJIS.dev} **Edit snipe**\n> ${text}`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    if (lower.includes('list')) {
      return message.reply({ components: [listContainer(entries)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const numberArg = args.find(a => /^\d+$/.test(a));
    const n = numberArg ? parseInt(numberArg, 10) : 1;
    if (n < 1 || n > editStore.MAX_PER_CHANNEL) {
      return message.reply({ components: [usageCard()], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (n > entries.length) {
      return message.reply({ components: [errorCard('Not that far back', `Only ${entries.length} saved edit(s) match.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    let index = n - 1;
    const sent = await message.reply({ components: [editContainer(entries, index, false, message.id)], flags: V2, allowedMentions: NO_MENTIONS });
    if (entries.length <= 1) return;

    const collector = sent.createMessageComponentCollector({
      filter: i => i.user.id === message.author.id && (i.customId === `es_older:${message.id}` || i.customId === `es_newer:${message.id}`),
      time: COLLECT_MS
    });

    collector.on('collect', async interaction => {
      if (interaction.customId === `es_older:${message.id}` && index < entries.length - 1) index += 1;
      else if (interaction.customId === `es_newer:${message.id}` && index > 0) index -= 1;
      await interaction.update({ components: [editContainer(entries, index, false, message.id)], flags: V2 }).catch(() => {});
    });

    collector.on('end', async () => {
      await sent.edit({ components: [editContainer(entries, index, true, message.id)], flags: V2 }).catch(() => {});
    });
  }
};
