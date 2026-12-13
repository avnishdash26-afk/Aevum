const { createCanvas } = require('canvas');
const {
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  AttachmentBuilder,
  MessageFlags,
} = require('discord.js');
const colorNames = require('../../utils/colorNames');
const {
  hexToRgb,
  rgbToHsl,
  getComplementary,
  getShades,
  randomHex,
  isValidHex,
} = require('../../utils/colorUtils');

function resolveInput(input) {
  if (!input) return randomHex();

  const cleaned = input.trim().toLowerCase();

  // RGB format: "255,87,51" or "255, 87, 51"
  const rgbMatch = cleaned.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (rgbMatch) {
    const [, r, g, b] = rgbMatch.map(Number);
    const clampedR = Math.min(255, Math.max(0, r));
    const clampedG = Math.min(255, Math.max(0, g));
    const clampedB = Math.min(255, Math.max(0, b));
    return '#' + [clampedR, clampedG, clampedB].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  // Hex format
  if (isValidHex(cleaned)) {
    return cleaned.startsWith('#') ? cleaned.toUpperCase() : `#${cleaned.toUpperCase()}`;
  }

  // Named color
  const named = colorNames[cleaned.replace(/\s+/g, '')];
  if (named) return named;

  return null;
}

function drawSwatchImage(mainHex, complementaryHex, shades) {
  const width = 600;
  const height = 260;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Main color block (left half)
  ctx.fillStyle = mainHex;
  ctx.fillRect(0, 0, 300, height);

  // Complementary block (top right)
  ctx.fillStyle = complementaryHex;
  ctx.fillRect(300, 0, 300, 80);

  // Shades row (bottom right)
  const shadeWidth = 300 / shades.length;
  shades.forEach((shade, i) => {
    ctx.fillStyle = shade;
    ctx.fillRect(300 + i * shadeWidth, 80, shadeWidth, height - 80);
  });

  return canvas.toBuffer('image/png');
}

module.exports = {
  name: 'color',
  aliases: ['colour'],
  async execute(message, args) {
    const input = args.join(' ');
    const hex = resolveInput(input);

    if (!hex) {
      await message.reply(
        'Could not recognize that color. Try a hex code (`#ff5733`), RGB (`255,87,51`), or a color name (`teal`).'
      );
      return;
    }

    const { r, g, b } = hexToRgb(hex);
    const hsl = rgbToHsl(r, g, b);
    const complementary = getComplementary(hex);
    const shades = getShades(hex, 5);

    const imageBuffer = drawSwatchImage(hex, complementary, shades);
    const attachment = new AttachmentBuilder(imageBuffer, { name: 'color.png' });

    const headerSection = new SectionBuilder()
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- **Color Preview**\n` +
          `> Hex: \`${hex}\`\n` +
          `> RGB: \`${r}, ${g}, ${b}\`\n` +
          `> HSL: \`${hsl.h}, ${hsl.s}%, ${hsl.l}%\``
        )
      )
      .setThumbnailAccessory(new ThumbnailBuilder().setURL('attachment://color.png'));

    const container = new ContainerBuilder()
      .setAccentColor(parseInt(hex.replace('#', ''), 16))
      .addSectionComponents(headerSection)
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- **Complementary**\n> \`${complementary}\``
        )
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- **Shades**\n> ${shades.map(s => `\`${s}\``).join(' ')}`
        )
      );

    await message.reply({
      components: [container],
      files: [attachment],
      flags: MessageFlags.IsComponentsV2,
    });
  },
};
