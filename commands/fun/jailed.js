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
    `- ${EMOJIS.dev} **Jailed avatar**\n` +
    `> \`${config.prefix}jailed\` — your avatar behind bars\n` +
    `> \`${config.prefix}jailed @user\` — someone else's avatar\n` +
    `> Attach an image to use it instead of an avatar`
  );

// Metal gradient used for every bar
function metal(ctx, x0, x1) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, '#2b2b2b');
  g.addColorStop(0.35, '#9a9a9a');
  g.addColorStop(0.5, '#cfcfcf');
  g.addColorStop(0.7, '#8a8a8a');
  g.addColorStop(1, '#2b2b2b');
  return g;
}

// The source photo covers the whole square, then gets a little darker so the bars stand out
async function renderJailed(sourceBuffer) {
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  const img = await loadImage(sourceBuffer);
  const scale = Math.max(SIZE / img.width, SIZE / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Vertical bars
  const count = 8;
  const spacing = SIZE / count;
  for (let i = 0; i < count; i++) {
    const x = spacing * i + spacing / 2 - 7;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = metal(ctx, x, x + 14);
    ctx.fillRect(x, 0, 14, SIZE);
    ctx.restore();
  }

  // Horizontal beams
  for (const y of [78, 252, 462]) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = metal(ctx, 0, SIZE);
    ctx.fillRect(0, y - 9, SIZE, 18);
    ctx.restore();
  }

  return canvas.toBuffer('image/png');
}

module.exports = {
  name: 'jailed',
  aliases: [],
  async execute(message) {
    const mentioned = message.mentions.users.first();
    const avatarUser = mentioned || message.author;
    const displayName = message.guild?.members.cache.get(avatarUser.id)?.displayName || avatarUser.username;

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
      png = await renderJailed(sourceBuffer);
    } catch {
      return message.reply({ components: [errorCard('Could not make the avatar', 'That image could not be read. Try a PNG, JPG or WEBP.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const file = new AttachmentBuilder(png, { name: 'jailed.png' });
    const embed = new EmbedBuilder()
      .setColor(config.embedColor)
      .setAuthor({ name: `${displayName} got jailed` })
      .setImage('attachment://jailed.png');

    return message.reply({ embeds: [embed], files: [file], allowedMentions: NO_MENTIONS });
  }
};
