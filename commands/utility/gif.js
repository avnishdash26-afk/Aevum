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

const V2 = MessageFlags.IsComponentsV2;

// ─────────────────────────────────────────────
// GIF source: nekos.best (no API key needed)
// ─────────────────────────────────────────────
const BASE = 'https://nekos.best/api/v2';
const USER_AGENT = 'mega-bot (discord.js)';
const CACHE_TTL_MS = 10 * 60 * 1000;
const AMOUNT = 10;

// Reaction words nekos.best serves GIFs for
const GIF_CATEGORIES = [
  'angry', 'baka', 'bite', 'blush', 'bored', 'cry', 'cuddle', 'dance', 'facepalm', 'feed',
  'handhold', 'handshake', 'happy', 'highfive', 'hug', 'kick', 'kiss', 'laugh', 'lurk', 'nod',
  'nom', 'nope', 'pat', 'peck', 'poke', 'pout', 'punch', 'run', 'shoot', 'shrug',
  'slap', 'sleep', 'smile', 'smug', 'stare', 'think', 'thumbsup', 'tickle', 'wave', 'wink',
  'yawn', 'yeet'
];

// In-memory cache: lowercase query -> { source, results: [urls], expiresAt }
const cache = new Map();

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`nekos.best request failed (${res.status})`);
  return res.json();
}

// A reaction word returns random GIFs from it; any other text searches GIF titles (anime titles, artists)
async function searchGifs(query) {
  const key = query.trim().toLowerCase();
  if (!key) return null;

  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached;

  try {
    const url = GIF_CATEGORIES.includes(key)
      ? `${BASE}/${key}?amount=${AMOUNT}`
      : `${BASE}/search?query=${encodeURIComponent(key)}&type=2&amount=${AMOUNT}`;
    const data = await getJson(url);
    const results = (data.results || []).map(r => r.url).filter(Boolean);
    if (results.length === 0) return null;

    const entry = { source: 'nekos.best', results, expiresAt: Date.now() + CACHE_TTL_MS };
    cache.set(key, entry);
    return entry;
  } catch (error) {
    console.error('❌ GIF search failed:', error.message);
    return null;
  }
}

function pickRandom(entry) {
  return entry.results[Math.floor(Math.random() * entry.results.length)];
}

// ─────────────────────────────────────────────
// Message panels
// ─────────────────────────────────────────────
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

// ─────────────────────────────────────────────
// Command
// ─────────────────────────────────────────────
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
