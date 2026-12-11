'use strict';
const { AttachmentBuilder, ContainerBuilder, EmbedBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const { createCanvas, loadImage } = require('canvas');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

const V2 = MessageFlags.IsComponentsV2;
const SIZE = 512;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const NO_MENTIONS = { parse: [] };

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usageCard = () =>
  card(
    `- ${EMOJIS.dev} **Gay avatar**\n` +
    `> \`${config.prefix}gay\` — your avatar with a rainbow tint\n` +
    `> \`${config.prefix}gay @user\` — someone else's avatar\n` +
    `> Attach an image to use it instead of an avatar`
  );

// The rainbow tint goes over the whole photo, from top to bottom, like the sample
async function renderPride(sourceBuffer) {
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  const img = await loadImage(sourceBuffer);
  ctx.drawImage(img, 0, 0, SIZE, SIZE);

  const tint = ctx.createLinearGradient(0, 0, 0, SIZE);
  tint.addColorStop(0, '#ff0000');
  tint.addColorStop(0.17, '#ff8800');
  tint.addColorStop(0.33, '#ffff00');
  tint.addColorStop(0.5, '#00ff00');
  tint.addColorStop(0.67, '#00ffff');
  tint.addColorStop(0.83, '#0000ff');
  tint.addColorStop(1, '#8a2be2');
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, SIZE, SIZE);

  return canvas.toBuffer('image/png');
}

module.exports = {
  name: 'gay',
  aliases: [],
  async execute(message, args, client) {
    const ownerId = config.ownerId ? String(config.ownerId) : null;
    const mentioned = message.mentions.users.first();
    const isBot = mentioned && mentioned.id === client.user.id;
    const isOwner = mentioned && ownerId && mentioned.id === ownerId;
    const uno = Boolean(isBot || isOwner);

    // Uno reverse: the author is framed, not the mentioned owner or bot
    const avatarUser = uno ? message.author : (mentioned || message.author);
    const displayName = message.guild?.members.cache.get(avatarUser.id)?.displayName || avatarUser.username;
    const authorName = message.member?.displayName || message.author.username;

    // Source: an attached image if there is one, otherwise the avatar
    const attached = [...message.attachments.values()].find(file => file.contentType?.startsWith('image/'));
    let sourceUrl = null;
    if (attached) {
      if (attached.size > MAX_IMAGE_BYTES) {
        return message.reply({ components: [errorCard('Image too large', 'Use an image under 8 MB.')], flags: V2, allowedMentions: NO_MENTIONS });
      }
      sourceUrl = attached.url;
    } else if (avatarUser) {
      sourceUrl = avatarUser.displayAvatarURL({ extension: 'png', size: 512 });
    }
    if (!sourceUrl) {
      return message.reply({ components: [usageCard()], flags: V2, allowedMentions: NO_MENTIONS });
    }

    let sourceBuffer;
    try {
      const res = await fetch(sourceUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      sourceBuffer = Buffer.from(await res.arrayBuffer());
    } catch {
      return message.reply({ components: [errorCard('Could not load the image', 'Try again, or attach a different image.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    let png;
    try {
      png = await renderPride(sourceBuffer);
    } catch {
      return message.reply({ components: [errorCard('Could not make the avatar', 'That image could not be read. Try a PNG, JPG or WEBP.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const file = new AttachmentBuilder(png, { name: 'gay-tint.png' });
    const embed = new EmbedBuilder()
      .setColor(config.embedColor)
      .setImage('attachment://gay-tint.png');

    let content;
    if (uno) {
      embed.setAuthor({ name: `🔄 Uno Reverse: ${authorName} got framed!` });
      if (isBot) {
        content = `🤖 Nice try <@${message.author.id}>. The bot can't be framed, so the Uno reverse is on you! 😂`;
      } else {
        content = `😎 <@${mentioned.id}> is the owner, so they're immune.\nNice try <@${message.author.id}>, Uno reverse! 😂`;
      }
    } else {
      embed.setAuthor({ name: `${displayName}'s gay avatar` });
    }

    return message.reply({ content, embeds: [embed], files: [file], allowedMentions: NO_MENTIONS });
  }
};
