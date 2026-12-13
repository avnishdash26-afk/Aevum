'use strict';
const { ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, PermissionsBitField, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const snipeStore = require('../../utils/snipeStore');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };
const LIST_SIZE = 10;

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usageCard = () =>
  card(
    `- ${EMOJIS.dev} **Snipe**\n` +
    `> \`${config.prefix}snipe\` — the last deleted message here\n` +
    `> \`${config.prefix}snipe <number>\` — an older one, up to ${snipeStore.MAX_PER_CHANNEL} back\n` +
    `> \`${config.prefix}snipe list\` — the last ${LIST_SIZE} deleted messages`
  );

// Who deleted it, in plain words
function deletedByText(entry) {
  if (entry.deletedBy?.type === 'user') return `${entry.deletedBy.name} (\`${entry.deletedBy.id}\`)`;
  if (entry.deletedBy?.type === 'author') return `${entry.authorName} (the author)`;
  return 'Unknown (the bot needs View Audit Log)';
}

// One deleted message, in the same layout as the log entries
function snipeCard(entry, position) {
  const sent = Math.floor((entry.createdAt || entry.deletedAt) / 1000);
  const deleted = Math.floor(entry.deletedAt / 1000);
  const text = entry.content ? `\`${entry.content.replace(/`/g, "'").replace(/\n/g, ' ').slice(0, 300)}\`` : '`(no text)`';
  const files = entry.attachments.filter(file => !file.image).map(file => `[${file.name}](${file.url})`);

  const lines =
    `${EMOJIS.arrow} **User:** \`${entry.authorName}\` • \`#${position}\`\n` +
    `${EMOJIS.bSparkle} **Message:** ${text}` + (files.length ? `\n${files.join('\n')}` : '') + `\n` +
    `${EMOJIS.bSparkle} **Sent:** <t:${sent}:F> • <t:${sent}:R>\n` +
    `${EMOJIS.bSparkle} **Deleted:** <t:${deleted}:F> • <t:${deleted}:R>\n` +
    `${EMOJIS.bSparkle} **Deleted by:** ${deletedByText(entry)}`;

  const container = new ContainerBuilder().setAccentColor(config.embedColor);
  container.addSectionComponents(
    new SectionBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(entry.avatarUrl))
  );

  const images = entry.attachments.filter(file => file.image);
  if (images.length) {
    const gallery = new MediaGalleryBuilder();
    for (const image of images.slice(0, 10)) gallery.addItems(new MediaGalleryItemBuilder().setURL(image.url));
    container.addMediaGalleryComponents(gallery);
  }
  return container;
}

// A short list of the most recent deleted messages
function listCard(entries) {
  const lines = entries.slice(0, LIST_SIZE).map((entry, i) => {
    const preview = (entry.content || (entry.attachments.length ? '_(attachment)_' : '_(no text)_')).replace(/\n/g, ' ').slice(0, 80);
    return `> **${i + 1}.** ${entry.authorName} · <t:${Math.floor(entry.deletedAt / 1000)}:R>\n> ${preview}`;
  });
  return card(`- ${EMOJIS.dev} **Recently deleted**\n${lines.join('\n')}`);
}

module.exports = {
  name: 'snipe',
  aliases: [],
  async execute(message, args) {
    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'Snipe only works in a server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
      return message.reply({ components: [errorCard('Permission required', `<@${message.author.id}> needs Manage Messages to use snipe.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const entries = snipeStore.list(message.channel.id);
    const choice = (args[0] || '').toLowerCase();

    if (choice === 'list') {
      if (entries.length === 0) {
        return message.reply({ components: [card(`- ${EMOJIS.dev} **Recently deleted**\n> Nothing has been deleted here recently.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      return message.reply({ components: [listCard(entries)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    if (entries.length === 0) {
      return message.reply({ components: [card(`- ${EMOJIS.dev} **Snipe**\n> Nothing has been deleted here recently.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    let index = 0;
    if (args.length > 0) {
      const n = parseInt(choice, 10);
      if (!/^\d+$/.test(choice) || n < 1 || n > snipeStore.MAX_PER_CHANNEL) {
        return message.reply({ components: [usageCard()], flags: V2, allowedMentions: NO_MENTIONS });
      }
      if (n > entries.length) {
        return message.reply({ components: [errorCard('Not that far back', `Only ${entries.length} deleted message(s) are saved here.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      index = n - 1;
    }

    return message.reply({ components: [snipeCard(entries[index], index + 1)], flags: V2, allowedMentions: NO_MENTIONS });
  }
};
