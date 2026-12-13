// Recent message edits, per channel, newest first. Up to 50 per channel. Kept in database/editsnipe.json on the host.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'database', 'editsnipe.json');
const MAX_PER_CHANNEL = 50;
const MAX_TEXT = 1000;

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, '{}');
      return {};
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load editsnipe.json:', error);
    return {};
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save editsnipe.json:', error);
  }
}

// Turns mentions into plain names, so nothing in the output pings or links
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

// Word-level diff. Removed words are struck through in "before", added words are bold in "after".
function highlight(before, after) {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  if (a.length > 300 || b.length > 300) return { before, after };

  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const outA = [];
  const outB = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      outA.push(a[i]);
      outB.push(b[j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      outA.push(a[i].trim() ? `~~${a[i]}~~` : a[i]);
      i++;
    } else {
      outB.push(b[j].trim() ? `**${b[j]}**` : b[j]);
      j++;
    }
  }
  while (i < n) outA.push(a[i].trim() ? `~~${a[i++]}~~` : a[i++]);
  while (j < m) outB.push(b[j].trim() ? `**${b[j++]}**` : b[j++]);
  return { before: outA.join(''), after: outB.join('') };
}

// Saves one edit. Skips bot messages, messages without their old text, and edits that did not change the text.
function record(oldMessage, newMessage) {
  if (!newMessage.guild || !newMessage.author || newMessage.author.bot) return false;
  if (oldMessage.content === null || oldMessage.content === undefined) return false;

  const before = plainText(oldMessage);
  const after = plainText(newMessage);
  if (before === after) return false;

  const attachments = [...newMessage.attachments.values()].map(file => ({ url: file.url, name: file.name, image: Boolean(file.contentType?.startsWith('image/')) }));
  const data = load();
  const list = data[String(newMessage.channelId)] || [];
  const entry = {
    messageId: String(newMessage.id),
    guildId: String(newMessage.guild.id),
    authorId: String(newMessage.author.id),
    authorName: newMessage.author.username,
    avatarUrl: newMessage.author.displayAvatarURL({ extension: 'png', size: 128 }),
    before,
    after,
    url: newMessage.url,
    attachments,
    sentAt: newMessage.createdTimestamp || Date.now(),
    editedAt: newMessage.editedTimestamp || Date.now()
  };
  data[String(newMessage.channelId)] = [entry, ...list].slice(0, MAX_PER_CHANNEL);
  save(data);
  return true;
}

// Newest first
function list(channelId) {
  return load()[String(channelId)] || [];
}

function clear(channelId) {
  const data = load();
  delete data[String(channelId)];
  save(data);
}

module.exports = { record, list, clear, highlight, MAX_PER_CHANNEL };
