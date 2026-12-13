'use strict';
// !serverlist: owner only. Lists every server the bot is in, biggest first, with its member count, ID and invite.
// Invites are permanent, made once per server, and remembered in database/serverInvites.json.
// A remembered invite is checked each time, and replaced if it was deleted or has expired.
// The list is split into several messages if it is longer than Discord's 2000-character limit.
const fs = require('fs');
const path = require('path');
const { ChannelType, PermissionFlagsBits } = require('discord.js');
const config = require('../../config');

const LIMIT = 1900;      // room left under Discord's 2000-character message limit
const NAME_MAX = 90;     // a very long server name is cut, so one line cannot fill a message
const WORKERS = 4;       // servers handled at the same time
const STORE = path.join(__dirname, '..', '..', 'database', 'serverInvites.json');
const NEEDED = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.CreateInstantInvite];
const NO_INVITE = 'no invite (bot lacks Create Invite)';

// Server names can hold line breaks or backticks, which would break the code block.
const clean = name => String(name).replace(/[\r\n]+/g, ' ').replace(/`/g, "'").trim().slice(0, NAME_MAX) || '(no name)';

function loadStore() {
  try {
    return JSON.parse(fs.readFileSync(STORE, 'utf8'));
  } catch (error) {
    return {};
  }
}

function saveStore(data) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  fs.writeFileSync(`${STORE}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${STORE}.tmp`, STORE);
}

// The best channel to make an invite in: the system, rules and updates channels first, then any text channel.
function pickChannel(guild, me) {
  const text = [...guild.channels.cache.values()]
    .filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0));
  const candidates = [guild.systemChannel, guild.rulesChannel, guild.publicUpdatesChannel, ...text].filter(Boolean);
  return candidates.find(c => c.permissionsFor?.(me)?.has(NEEDED)) || null;
}

// The invite for one server: the remembered one if it still works, otherwise a new permanent one. Null if none can be made.
async function inviteFor(client, guild, saved, log = console) {
  const known = saved[guild.id];
  if (known?.code) {
    try {
      await client.fetchInvite(known.code);
      return known.url;
    } catch (error) {
      // Deleted or expired: a new one is made below.
    }
  }
  const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
  const channel = me ? pickChannel(guild, me) : null;
  if (!channel) return null;
  try {
    const invite = await channel.createInvite({ maxAge: 0, maxUses: 0, unique: false, reason: 'Server list invite (bot owner)' });
    saved[guild.id] = { code: invite.code, url: invite.url, channelId: channel.id, at: new Date().toISOString() };
    return invite.url;
  } catch (error) {
    log.error(`serverlist: could not make an invite for ${guild.id}: ${error.message}`);
    return null;
  }
}

// Runs the work for every server, a few at a time. Results keep the order of the servers.
async function mapLimited(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

// Splits the lines into messages. Each message is a code block, and the header goes on top of the first one.
function buildMessages(header, lines) {
  const messages = [];
  let block = [];
  let size = header.length + 12;
  for (const line of lines) {
    if (block.length && size + line.length + 1 > LIMIT) {
      messages.push(block);
      block = [];
      size = 12;
    }
    block.push(line);
    size += line.length + 1;
  }
  if (block.length) messages.push(block);
  return messages.map((b, i) => `${i === 0 ? `${header}\n` : ''}\`\`\`js\n${b.join('\n')}\n\`\`\``);
}

module.exports = {
  name: 'serverlist',
  aliases: ['guildlist'],
  category: 'Owner',
  description: 'Owner only: lists every server the bot is in, biggest first, with member counts, IDs and invites.',
  usage: '',
  buildMessages,
  inviteFor,
  async execute(message, args, client) {
    if (message.author.id !== String(config.ownerId)) return message.reply('Only the bot owner can use this.');
    await message.channel.sendTyping?.().catch(() => {});

    const guilds = [...client.guilds.cache.values()].sort((a, b) => b.memberCount - a.memberCount);
    const total = guilds.reduce((sum, g) => sum + g.memberCount, 0);
    const header = `**${client.user.username} — ${guilds.length} Servers | ${total} Total Members**`;

    const saved = loadStore();
    const before = JSON.stringify(saved);
    const invites = await mapLimited(guilds, WORKERS, g => inviteFor(client, g, saved));
    if (JSON.stringify(saved) !== before) saveStore(saved);

    const lines = guilds.map((g, i) => `${i + 1}. ${clean(g.name)} | ${g.memberCount} members | ${g.id} | ${invites[i] || NO_INVITE}`);
    const messages = buildMessages(header, lines.length ? lines : ['(the bot is not in any server)']);
    await message.reply({ content: messages[0], allowedMentions: { parse: [] } });
    for (const content of messages.slice(1)) {
      await message.channel.send({ content, allowedMentions: { parse: [] } });
    }
  }
};
