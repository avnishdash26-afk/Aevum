'use strict';
const { ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const config = require('../config');
const EMOJIS = require('./emojis');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };
const COOLDOWN_MS = 5000;
const BASE = 'https://nekos.best/api/v2';
const USER_AGENT = 'mega-bot (discord.js)';

const cooldowns = new Map();

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

// One random anime GIF from nekos.best for the endpoint, or null if none
async function fetchAnimeGif(endpoint) {
  try {
    const res = await fetch(`${BASE}/${endpoint}?amount=1`, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new Error(`nekos.best responded ${res.status}`);
    const data = await res.json();
    return data.results?.[0]?.url || null;
  } catch (error) {
    console.error(`❌ nekos.best ${endpoint} failed:`, error.message);
    return null;
  }
}

// Builds one self-only action command.
// key: command name, endpoint: nekos.best endpoint, phrase: what the line says after the name.
function makeAnimeAction(key, endpoint, phrase) {
  return {
    name: key,
    aliases: [],
    async execute(message) {
      const cooldownKey = `${key}:${message.author.id}`;
      const wait = (cooldowns.get(cooldownKey) || 0) + COOLDOWN_MS - Date.now();
      if (wait > 0) {
        return message.reply({ components: [errorCard('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      cooldowns.set(cooldownKey, Date.now());

      const user = message.member?.displayName || message.author.username;
      const url = await fetchAnimeGif(endpoint);
      if (!url) {
        return message.reply({ components: [errorCard('No GIF found', `Could not load a GIF for \`${config.prefix}${key}\` right now. Try again later.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }

      const container = new ContainerBuilder()
        .setAccentColor(config.embedColor)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${user}** ${phrase}`))
        .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url)));

      return message.reply({ components: [container], flags: V2, allowedMentions: NO_MENTIONS });
    }
  };
}

module.exports = { makeAnimeAction, V2, NO_MENTIONS, card };
