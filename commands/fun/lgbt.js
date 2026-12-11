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
    `- ${EMOJIS.dev} **LGBT pride avatar**\n` +
    `> \`${config.prefix}lgbt\` — your avatar with a pride ring\n` +
    `> \`${config.prefix}lgbt @user\` — someone else's avatar\n` +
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

// The photo keeps its own colours. The rainbow ring sits at the edge, with a glow in each segment's colour.
async function renderPride(sourceBuffer) {
  const canvas = createCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d');
  const c = SIZE / 2;
  const ringR = c - 30;
  // Ring is 22px thick, so its inner edge is at ringR - 11. The photo reaches just under it.
  const photoR = ringR - 11 + 2;

  // The photo, zoomed to fill the space up to the ring, in its natural colours
  const img = await loadImage(sourceBuffer);
  drawCoverCircle(ctx, img, c, c, photoR);

  // Rainbow ring: small arcs that step through the hues. Each arc's glow uses its own colour.
  ctx.save();
  ctx.lineWidth = 22;
  for (let angle = 0; angle < 360; angle++) {
    const colour = `hsl(${angle}, 100%, 55%)`;
    ctx.beginPath();
    ctx.strokeStyle = colour;
    ctx.shadowColor = colour;
    ctx.shadowBlur = 16;
    ctx.arc(c, c, ringR, (angle - 0.5) * Math.PI / 180, (angle + 1.5) * Math.PI / 180);
    ctx.stroke();
  }
  ctx.restore();

  return canvas.toBuffer('image/png');
}

module.exports = {
  name: 'lgbt',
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
      return message.reply({ components: [errorCard('Could not make the pride avatar', 'That image could not be read. Try a PNG, JPG or WEBP.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const file = new AttachmentBuilder(png, { name: 'lgbt-pride.png' });
    const embed = new EmbedBuilder()
      .setColor(config.embedColor)
      .setImage('attachment://lgbt-pride.png');

    let content;
    if (uno) {
      embed.setAuthor({ name: `🔄 Uno Reverse: ${authorName} got framed!` });
      if (isBot) {
        content = `🤖 Nice try <@${message.author.id}>. The bot can't be framed, so the Uno reverse is on you! 😂`;
      } else {
        content = `😎 <@${mentioned.id}> is the owner, so they're immune.\nNice try <@${message.author.id}>, Uno reverse! 😂`;
      }
    } else {
      embed.setAuthor({ name: `${displayName}'s LGBT pride avatar` });
    }

    return message.reply({ content, embeds: [embed], files: [file], allowedMentions: NO_MENTIONS });
  }
};
