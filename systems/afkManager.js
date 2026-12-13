'use strict';
const fs = require('fs');
const path = require('path');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder
} = require('discord.js');
const config = require('../config');
const EMOJIS = require('../utils/emojis');

const DATA_PATH = path.join(__dirname, '..', 'database', 'afk.json');
const MAX_STORED_MENTIONS = 25; // newest mentions kept per AFK session
const SHOWN_MENTIONS = 10;      // mentions listed in the welcome-back panel

const V2 = MessageFlags.IsComponentsV2;
const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

// ========================================
// FILE HELPERS
// ========================================
function loadAfkData() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      fs.writeFileSync(DATA_PATH, '{}');
      return {};
    }
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load afk.json:', error);
    return {};
  }
}

function saveAfkData(data) {
  try {
    fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save afk.json:', error);
  }
}

function formatDuration(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (seconds || parts.length === 0) parts.push(`${seconds}s`);

  return parts.join(' ');
}

// ========================================
// PUBLIC API
// ========================================
// scope: 'server' | 'global'. guildId is required when scope is 'server', null when 'global'.
function setAfk(userId, reason, scope, guildId) {
  const data = loadAfkData();

  data[userId] = {
    reason: reason || null,
    since: Date.now(),
    scope,
    guildId: scope === 'server' ? guildId : null,
    mentions: [],
    mentionCount: 0
  };

  saveAfkData(data);
}

// Returns the AFK entry for this user IF it applies in the given guild
function getActiveAfk(data, userId, guildId) {
  const entry = data[userId];
  if (!entry) return null;
  if (entry.scope === 'global') return entry;
  if (entry.scope === 'server' && entry.guildId === guildId) return entry;
  return null;
}

function isAfk(userId, guildId) {
  const data = loadAfkData();
  return Boolean(getActiveAfk(data, userId, guildId));
}

// Link button to the exact message that mentioned the AFK user
function jumpButtonRow(url) {
  if (!url) return null;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('Jump to message').setStyle(ButtonStyle.Link).setURL(url)
  );
}

// ========================================
// Notify channel + DM the AFK user when mentioned
// ========================================
async function handleMentions(message) {
  if (message.mentions.users.size === 0) return;

  const data = loadAfkData();
  let changed = false;

  for (const [, user] of message.mentions.users) {
    if (user.bot) continue;
    if (user.id === message.author.id) continue;

    const afkData = getActiveAfk(data, user.id, message.guild.id);
    if (!afkData) continue;

    const nowSeconds = Math.floor(Date.now() / 1000);
    const url = message.url;

    // Record the mention, including the link to the exact message
    if (!Array.isArray(afkData.mentions)) afkData.mentions = [];
    afkData.mentions.push({
      by: message.author.tag,
      byId: message.author.id,
      guildId: message.guild.id,
      channelId: message.channel.id,
      messageId: message.id,
      url,
      timestamp: nowSeconds
    });
    if (afkData.mentions.length > MAX_STORED_MENTIONS) {
      afkData.mentions = afkData.mentions.slice(-MAX_STORED_MENTIONS);
    }
    afkData.mentionCount = (afkData.mentionCount || 0) + 1;
    changed = true;

    // 1) Channel reply to the mention, with a jump link
    const durationText = formatDuration(Date.now() - afkData.since);
    const channelContainer = panel(
      `- ${EMOJIS.moon} **${user.username}** is AFK\n` +
      `> ${EMOJIS.clock} AFK for **${durationText}**\n` +
      `> ${EMOJIS.dot} ${afkData.reason ? afkData.reason : 'I am AFK'}`
    );
    const channelRow = jumpButtonRow(url);
    if (channelRow) channelContainer.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(channelRow);

    await message.reply({ components: [channelContainer], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

    // 2) DM the AFK user, with the same jump link
    const dmContainer = panel(
      `- ${EMOJIS.arrow} **You were mentioned**\n` +
      `> **Server:** ${message.guild.name}\n` +
      `> **Channel:** <#${message.channel.id}>\n` +
      `> **By:** ${message.author.tag}\n` +
      `> **When:** <t:${nowSeconds}:F> (<t:${nowSeconds}:R>)`
    );
    const dmRow = jumpButtonRow(url);
    if (dmRow) dmContainer.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(dmRow);

    await user.send({ components: [dmContainer], flags: V2, allowedMentions: { parse: [] } }).catch(() => {
      // DMs closed — silently ignore
    });
  }

  if (changed) saveAfkData(data);
}

// ========================================
// Clear AFK + welcome back summary when they message again
// ========================================
async function handleReturn(message) {
  const data = loadAfkData();
  const afkData = getActiveAfk(data, message.author.id, message.guild.id);
  if (!afkData) return;

  const durationText = formatDuration(Date.now() - afkData.since);
  const mentions = Array.isArray(afkData.mentions) ? afkData.mentions : [];
  const total = Math.max(afkData.mentionCount || 0, mentions.length);

  const container = panel(
    `- ${EMOJIS.tick} **Welcome back, ${message.author.username}**\n` +
    `> You were AFK for **${durationText}**` +
    (total ? `\n> **Mentions while AFK:** ${total}` : '')
  );

  if (mentions.length > 0) {
    const shown = mentions.slice(-SHOWN_MENTIONS).reverse(); // newest first
    const lines = shown.map(m => {
      const jump = m.url ? `[Jump](${m.url})` : 'link unavailable';
      return `> ${EMOJIS.dot} **${m.by}** • <t:${m.timestamp}:R> • ${jump}`;
    });

    container
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `**Recent mentions**\n` + lines.join('\n') +
        (total > shown.length ? `\n-# +${total - shown.length} more` : '')
      ));
  }

  delete data[message.author.id];
  saveAfkData(data);

  await message.reply({ components: [container], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
}

module.exports = { handleMentions, handleReturn, setAfk, isAfk, formatDuration };
