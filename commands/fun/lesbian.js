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
    `- ${EMOJIS.dev} **Lesbian pride avatar**\n` +
    `> \`${config.prefix}lesbian\` — your avatar with the lesbian pride ring\n` +
    `> \`${config.prefix}lesbian @user\` — someone else's avatar\n` +
    `> Attach an image to use it instead of an avatar`
  );

// Draws the photo so it covers the whole circle (zoomed in, centred, no gaps)
function drawCoverCircle(ctx, img, cx, cy, r) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const scale = Math.max((r * 2) / img.width, (r * 2) / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  ctx.restore();
}

// The seven flag colours, from top to bottom
const BANDS = ['#D52D00', '#EF7627', '#FF9A56', '#FFFFFF', '#D162A4', '#B55690', '#A30262'];

// Draws a ring of short arcs, each arc coloured by its height, so the stripes run across the ring like the flag
function drawFlagRing(ctx, c, top, height, radius, lineWidth, alpha) {
  ctx.save();
  ctx.lineWidth = lineWidth;
  ctx.globalAlpha = alpha;
  for (let angle = 0; angle < 360; angle++) {
    const y = c + radius * Math.sin((angle * Math.PI) / 180);
    const index = Math.min(BANDS.length - 1, Math.max(0, Math.floor(((y - top) / height) * BANDS.length)));
    ctx.beginPath();
    ctx.strokeStyle = BANDS[index];
    ctx.arc(c, c, radius, (angle - 0.5) * Math.PI / 180, (angle + 1.5) * Math.PI / 180);
    ctx.stroke();
  }
  ctx.restore();
}

// The lesbian flag as a thick ring around the photo, with a soft glow in the stripe colours
async function renderPride(sourceBuffer) {
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  const c = SIZE / 2;
  const outerR = c - 14;
  const photoR = outerR - 52;
  const top = c - outerR;
  const height = outerR * 2;

  // Glow just outside the ring, fading out
  [0.45, 0.3, 0.18, 0.08].forEach((alpha, i) => {
    drawFlagRing(ctx, c, top, height, outerR + 2 + i * 2, 2, alpha);
  });

  // The photo, zoomed to reach under the ring
  const img = await loadImage(sourceBuffer);
  drawCoverCircle(ctx, img, c, c, photoR + 2);

  // Soft shadow along the inside edge of the ring, so the photo looks set into it
  ctx.save();
  const edge = ctx.createRadialGradient(c, c, photoR - 22, c, c, photoR + 2);
  edge.addColorStop(0, 'rgba(0, 0, 0, 0)');
  edge.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
  ctx.beginPath();
  ctx.arc(c, c, photoR + 2, 0, Math.PI * 2);
  ctx.fillStyle = edge;
  ctx.fill();
  ctx.restore();

  // The ring itself, drawn over the photo edge
  drawFlagRing(ctx, c, top, height, (outerR + photoR) / 2, outerR - photoR, 1);

  return canvas.toBuffer('image/png');
}

module.exports = {
  name: 'lesbian',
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

    const file = new AttachmentBuilder(png, { name: 'lesbian-pride.png' });
    const embed = new EmbedBuilder()
      .setColor(config.embedColor)
      .setImage('attachment://lesbian-pride.png');

    let content;
    if (uno) {
      embed.setAuthor({ name: `🔄 Uno Reverse: ${authorName} got framed!` });
      if (isBot) {
        content = `🤖 Nice try <@${message.author.id}>. The bot can't be framed, so the Uno reverse is on you! 😂`;
      } else {
        content = `😎 <@${mentioned.id}> is the owner, so they're immune.\nNice try <@${message.author.id}>, Uno reverse! 😂`;
      }
    } else {
      embed.setAuthor({ name: `${displayName}'s lesbian pride avatar` });
    }

    return message.reply({ content, embeds: [embed], files: [file], allowedMentions: NO_MENTIONS });
  }
};
