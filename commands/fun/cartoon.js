'use strict';
// !cartoon: turns an avatar into a cartoon. No mention or ID: the author's avatar.
// A mention or a user ID: that user's avatar. Needs the sharp package (npm install sharp).
const sharp = require('sharp');
const { ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, TextDisplayBuilder, AttachmentBuilder } = require('discord.js');
const config = require('../../config');
const { cartoonize } = require('../../utils/cartoon-filter');

const SIZE = 512;
const COOLDOWN_MS = 10 * 1000;
const lastUse = new Map();

async function avatarBuffer(user) {
  const res = await fetch(user.displayAvatarURL({ extension: 'png', size: 512 }));
  if (!res.ok) throw new Error(`avatar download failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

module.exports = {
  name: 'cartoon',
  aliases: [],
  category: 'Fun',
  description: 'Turns an avatar into a cartoon. Use with no target for your own avatar, or mention someone or give a user ID.',
  usage: '[@user or user ID]',
  async execute(message, args, client) {
    const wait = (lastUse.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) return message.reply(`Please wait ${Math.ceil(wait / 1000)} second(s) before using this again.`);
    lastUse.set(message.author.id, Date.now());

    // Who to draw: a mention, a user ID, or the author
    let target = message.author;
    const mentioned = message.mentions.users.first();
    if (mentioned) {
      target = mentioned;
    } else if (args[0] && /^\d{17,20}$/.test(args[0])) {
      target = await client.users.fetch(args[0]).catch(() => null);
      if (!target) return message.reply('I could not find a user with that ID.');
    }

    const input = await avatarBuffer(target).catch(() => null);
    if (!input) return message.reply('I could not download that avatar. Try again.');

    try {
      const { data, info } = await sharp(input)
        .resize(SIZE, SIZE, { fit: 'cover' })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const cartoon = cartoonize(new Uint8Array(data), info.width, info.height);
      const png = await sharp(Buffer.from(cartoon), { raw: { width: info.width, height: info.height, channels: 3 } }).png().toBuffer();

      const file = new AttachmentBuilder(png, { name: 'cartoon.png' });
      const container = new ContainerBuilder()
        .setAccentColor(config.embedColor)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Cartoon avatar of ${target.displayName ?? target.username}**`))
        .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://cartoon.png')))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# Requested by ${message.author.username}`));

      return message.reply({
        components: [container],
        files: [file],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] }
      });
    } catch (error) {
      console.error('Cartoon command failed:', error.message);
      return message.reply('I could not make the cartoon. Try a different avatar.');
    }
  }
};
