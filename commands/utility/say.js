'use strict';
const { ContainerBuilder, EmbedBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

const V2 = MessageFlags.IsComponentsV2;
const COOLDOWN_MS = 5000;
const MAX_TEXT = 2000;
const LIMITS = { title: 256, description: 4096, footer: 2048, author: 256, total: 6000 };
// Embed fields, in the order they appear between the | separators
const FIELDS = ['title', 'description', 'footer', 'color', 'url', 'author', 'image', 'thumbnail', 'timestamp'];
// Nothing in the text can ping anyone, including @everyone and @here
const NO_MENTIONS = { parse: [] };

// Real-time values. Each one is replaced with the current value when the command runs.
// Icons become image links, so they work in thumbnail, image, author or url fields.
const VARIABLES = {
  servericon: ctx => ctx.guild?.iconURL({ size: 1024, extension: 'png' }) || '',
  servername: ctx => ctx.guild?.name || '',
  serverid: ctx => ctx.guild?.id || '',
  membercount: ctx => (ctx.guild?.memberCount ?? '').toString(),
  boticon: ctx => ctx.client.user.displayAvatarURL({ size: 1024, extension: 'png' }),
  botname: ctx => ctx.client.user.username,
  botid: ctx => ctx.client.user.id,
  usericon: ctx => ctx.message.author.displayAvatarURL({ size: 1024, extension: 'png' }),
  username: ctx => ctx.message.author.username,
  displayname: ctx => ctx.message.member?.displayName || ctx.message.author.username,
  userid: ctx => ctx.message.author.id,
  channelname: ctx => ctx.message.channel.name || '',
  channelid: ctx => ctx.message.channel.id,
  date: () => new Date().toISOString().slice(0, 10),
  timestamp: () => String(Math.floor(Date.now() / 1000)),
};

// Replaces {name} with its value. Unknown names are left as typed.
function expandVariables(text, ctx) {
  return String(text).replace(/\{(\w+)\}/g, (whole, name) =>
    Object.prototype.hasOwnProperty.call(VARIABLES, name) ? VARIABLES[name](ctx) : whole
  );
}

const cooldowns = new Map();

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usageCard = () =>
  card(
    `- ${EMOJIS.dev} **Say usage**\n` +
    `> \`${config.prefix}say <text>\` — send text in this channel\n` +
    `> Reply to a message with \`${config.prefix}say <text>\` to reply to that message\n` +
    `> \`${config.prefix}say embed[title|description|footer|color|url|author|image|thumbnail|timestamp]\` — send an embed\n` +
    `> Any embed field can be empty, but at least one must have text. Example: \`${config.prefix}say embed[|hi]\`\n` +
    `> Variables: {servericon} {boticon} {usericon} {servername} {serverid} {membercount} {botname} {botid} {username} {displayname} {userid} {channelname} {channelid} {date} {timestamp}`
  );

const isHttpUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

// Splits the inside of embed[...] into named fields. Missing fields are empty.
function parseEmbed(body) {
  const parts = body.split('|').map(part => part.trim());
  if (parts.length > FIELDS.length) {
    return { error: ['Too many fields', `An embed has at most ${FIELDS.length} fields separated by |.`] };
  }
  const fields = {};
  FIELDS.forEach((name, i) => { fields[name] = parts[i] ?? ''; });
  return { fields };
}

// Checks every field and builds a valid embed. Returns { embed } or { error: [reason, detail] }.
function buildEmbed(f) {
  if (!Object.values(f).some(value => value)) {
    return { error: ['The embed is empty', 'Fill in at least one field.'] };
  }
  for (const key of ['title', 'description', 'footer', 'author']) {
    if (f[key].length > LIMITS[key]) {
      return { error: [`The ${key} is too long`, `Keep it under ${LIMITS[key]} characters.`] };
    }
  }
  const total = f.title.length + f.description.length + f.footer.length + f.author.length;
  if (total > LIMITS.total) {
    return { error: ['The embed is too long', `Keep the whole embed under ${LIMITS.total} characters.`] };
  }
  for (const key of ['url', 'image', 'thumbnail']) {
    if (f[key] && !isHttpUrl(f[key])) {
      return { error: [`The ${key} is not a valid link`, 'Links must start with http:// or https://'] };
    }
  }
  let colour = null;
  if (f.color) {
    const hex = f.color.replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
      return { error: ['The color is not valid', 'Use a hex colour such as #ff8800.'] };
    }
    colour = parseInt(hex, 16);
  }
  let time = null;
  if (f.timestamp) {
    time = f.timestamp.toLowerCase() === 'now' ? Date.now() : Date.parse(f.timestamp);
    if (Number.isNaN(time)) {
      return { error: ['The timestamp is not valid', 'Use now, or a date such as 2026-08-01T12:00:00Z.'] };
    }
  }

  const embed = new EmbedBuilder();
  if (f.title) embed.setTitle(f.title);
  if (f.description) embed.setDescription(f.description);
  if (f.footer) embed.setFooter({ text: f.footer });
  if (f.author) embed.setAuthor({ name: f.author });
  if (colour !== null) embed.setColor(colour);
  if (f.url) embed.setURL(f.url);
  if (f.image) embed.setImage(f.image);
  if (f.thumbnail) embed.setThumbnail(f.thumbnail);
  if (time !== null) embed.setTimestamp(time);
  return { embed };
}

module.exports = {
  name: 'say',
  aliases: [],
  parseEmbed,
  buildEmbed,
  async execute(message, args, client) {
    // Everything after "say", as typed
    const raw = message.content.slice(config.prefix.length).trim().slice('say'.length).trim();
    const attachments = [...message.attachments.values()].map(file => file.url);
    const ctx = { message, client };

    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      return message.reply({ components: [errorCard('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const embedMatch = raw.match(/^embed\[([\s\S]*)\]$/i);
    let payload;

    if (embedMatch) {
      const parsed = parseEmbed(embedMatch[1]);
      if (parsed.error) {
        return message.reply({ components: [errorCard(...parsed.error)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      // Expand variables in every field, then check the result
      const expanded = {};
      for (const key of FIELDS) expanded[key] = expandVariables(parsed.fields[key], ctx).trim();
      const built = buildEmbed(expanded);
      if (built.error) {
        return message.reply({ components: [errorCard(...built.error)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      payload = { embeds: [built.embed] };
    } else {
      if (!raw && attachments.length === 0) {
        return message.reply({ components: [usageCard()], flags: V2, allowedMentions: NO_MENTIONS });
      }
      if (raw.length > MAX_TEXT) {
        return message.reply({ components: [errorCard('Too long', `Keep the text under ${MAX_TEXT} characters.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      payload = { content: expandVariables(raw, ctx) || undefined };
    }

    // Reply mode: answer the message this command replies to
    let replied = null;
    if (message.reference?.messageId) {
      replied = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
      if (!replied) {
        return message.reply({ components: [errorCard('Message not found', 'The message you replied to could not be loaded.')], flags: V2, allowedMentions: NO_MENTIONS });
      }
    }

    cooldowns.set(message.author.id, Date.now());
    if (attachments.length) payload.files = attachments;
    payload.allowedMentions = NO_MENTIONS;

    try {
      if (replied) await replied.reply(payload);
      else await message.channel.send(payload);
    } catch {
      return message.reply({ components: [errorCard('I could not send that', 'Check that I can send messages and attach files in this channel.')], flags: V2, allowedMentions: NO_MENTIONS }).catch(() => {});
    }

    await message.delete().catch(() => {});
  }
};
