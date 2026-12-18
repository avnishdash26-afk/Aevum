// Recently deleted messages, per channel, newest first. Up to 50 per channel. Kept in database/snipe.json on the host.
const fs = require('fs');
const path = require('path');
const { AuditLogEvent, PermissionsBitField } = require('discord.js');

const FILE = path.join(__dirname, '..', 'database', 'snipe.json');
const MAX_PER_CHANNEL = 50;
const MAX_TEXT = 1000;
const AUDIT_WINDOW_MS = 15 * 1000;

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, '{}');
      return {};
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load snipe.json:', error);
    return {};
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save snipe.json:', error);
  }
}

// Turns <@id>, <@&id> and <#id> into plain names, so nothing in the snipe output pings or links
function plainText(message) {
  let text = message.content || '';
  for (const user of message.mentions?.users?.values() || []) {
    text = text.replace(new RegExp(`<@!?${user.id}>`, 'g'), `@${user.username}`);
  }
  for (const role of message.mentions?.roles?.values() || []) {
    text = text.replace(new RegExp(`<@&${role.id}>`, 'g'), `@${role.name}`);
  }
  text = text.replace(/<#(\d+)>/g, (whole, id) => {
    const channel = message.guild?.channels.cache.get(id);
    return channel ? `#${channel.name}` : '#deleted-channel';
  });
  return text.slice(0, MAX_TEXT);
}

// Who deleted the message, from the audit log. Needs View Audit Log; the audit log only records other people's deletes.
async function findDeleter(message) {
  if (!message.guild || !message.author) return { type: 'unknown' };
  const me = message.guild.members.me;
  if (!me?.permissions.has(PermissionsBitField.Flags.ViewAuditLog)) return { type: 'unknown' };

  const logs = await message.guild.fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 10 }).catch(() => null);
  if (!logs) return { type: 'unknown' };

  const entry = logs.entries.find(e =>
    e.target?.id === message.author.id &&
    (!e.extra?.channel || e.extra.channel.id === message.channelId) &&
    Date.now() - e.createdTimestamp < AUDIT_WINDOW_MS
  );
  if (!entry) return { type: 'author' };
  return { type: 'user', id: String(entry.executor.id), name: entry.executor.username };
}

// Saves one deleted message. Bot messages and messages Discord no longer has the details of are skipped.
function record(message, deletedBy = { type: 'unknown' }) {
  if (!message.guild || !message.author || message.author.bot) return false;
  const text = plainText(message);
  const attachments = [...message.attachments.values()].map(file => ({ url: file.url, name: file.name, image: Boolean(file.contentType?.startsWith('image/')) }));
  if (!text && attachments.length === 0) return false;

  const data = load();
  const list = data[String(message.channelId)] || [];
  const entry = {
    guildId: String(message.guild.id),
    authorId: String(message.author.id),
    authorName: message.author.username,
    avatarUrl: message.author.displayAvatarURL({ extension: 'png', size: 128 }),
    content: text,
    attachments,
    createdAt: message.createdTimestamp || Date.now(),
    deletedAt: Date.now(),
    deletedBy
  };
  data[String(message.channelId)] = [entry, ...list].slice(0, MAX_PER_CHANNEL);
  save(data);
  return true;
}

// Newest first
function list(channelId) {
  return load()[String(channelId)] || [];
}

module.exports = { record, list, findDeleter, MAX_PER_CHANNEL };
