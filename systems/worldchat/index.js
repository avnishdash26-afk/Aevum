'use strict';
// Worldchat: a normal (not anonymous) chat across servers. All links and server invites are blocked.
// Each server chooses what its copy shows (emojis, stickers, images) and its own blocked words, which stop both sending and receiving.
// Worldchat: a normal (not anonymous) chat across servers. Each server that runs !worldchat setup gets a webhook in
// its chat channel. Messages are copied to every other hub through those webhooks, with the sender's name and avatar.
// The sender's own server keeps the original. Edits and deletes are copied to every hub. Reactions are copied too.
// Moderation: the owner can ban a user from the whole network; a server can hide a user from its own copy (mute or block).
const path = require('path');
const { WebhookClient, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, MessageFlags } = require('discord.js');
const config = require('../../config');
const { createStore } = require('../../utils/gan/storage');
const { createRateLimiter } = require('../../utils/gan/rate-limit');
const { loadWorldchatConfig, ACCOUNT_MIN_AGE_MS } = require('../../utils/worldchat/config');

const TEMP_MS = 7000;
const GAP_MS = 1200; // pause between copies, so Discord's rate limit is not hit

let instance = null;
const getWorldchat = () => instance;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Custom emoji such as <:name:id> or <a:name:id>. They stay as emoji in the text, so they show as emoji
// wherever the viewer can use them. A server can choose to show them by name instead (setting: emojis).
const CUSTOM_EMOJI = /<(a?):([A-Za-z0-9_]+):(\d+)>/g;
// What each server's copy shows. Emoji, sticker and image settings are on by default.
const DEFAULTS = { emojis: true, stickers: true, images: true };
const SETTING_KEYS = Object.keys(DEFAULTS);
// Every link is blocked, and so is every server invite.
const LINK_RE = /(https?:\/\/|www\.)\S+/i;
const INVITE_RE = /(discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg)\/[\w-]+/i;

// Letters and digits only, lowercase: "f u c k" becomes "fuck", so spacing and punctuation cannot hide a word.
const squeeze = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const containsBlockedWord = (text, words) => {
  const sq = squeeze(text);
  return [...words].some(w => w && sq.includes(w));
};

// The reason a server cannot send this message, or null. Checks links and invites, then that server's own blocked words.
function ruleViolation(text, words) {
  const raw = String(text || '');
  if (INVITE_RE.test(raw)) return 'server invite links are not allowed in worldchat.';
  if (LINK_RE.test(raw)) return 'links are not allowed in worldchat.';
  if (containsBlockedWord(raw, words)) return 'that message uses a word this server has blocked.';
  return null;
}

async function startWorldchat(client, { dataDir = path.join(process.cwd(), 'worldchat-data'), env = process.env, log = console } = {}) {
  const cfg = loadWorldchatConfig(env);
  const store = createStore({ dir: dataDir });
  const limiter = createRateLimiter();

  const hubs = new Map();     // guildId -> { channelId, webhookId, webhookToken }
  const messages = new Map(); // seq -> { guildId, channelId, messageId, quote, text, copies: Map(guildId -> { webhookId, webhookToken, messageId }) }
  const bySource = new Map(); // source message ID -> seq
  const byCopy = new Map();   // copy message ID -> seq
  const hidden = new Set();   // `${guildId}:${userId}`: messages hidden from that server's copy (mute and block)
  const blocked = new Set();  // `${guildId}:${userId}`: reactions not copied into that server (block only)
  const banned = new Set();   // userId
  let counter = 0;

  for (const r of store.readAll('hubs').records) {
    if (r.type === 'hub') hubs.set(r.guildId, { channelId: r.channelId, webhookId: r.webhookId, webhookToken: r.webhookToken });
    if (r.type === 'hub-removed') hubs.delete(r.guildId);
  }
  for (const r of store.readAll('messages').records) {
    if (r.type === 'msg') {
      messages.set(r.seq, { guildId: r.guildId, channelId: r.channelId, messageId: r.messageId, quote: r.quote, text: r.text, replyBox: r.replyBox || null, copies: new Map() });
      bySource.set(r.messageId, r.seq);
      counter = Math.max(counter, r.seq);
    }
    if (r.type === 'copy' && messages.has(r.seq)) {
      messages.get(r.seq).copies.set(r.guildId, { webhookId: r.webhookId, webhookToken: r.webhookToken, messageId: r.messageId });
      byCopy.set(r.messageId, r.seq);
    }
    if (r.type === 'edit' && messages.has(r.seq)) messages.get(r.seq).text = r.text;
  }
  for (const r of store.readAll('moderation').records) {
    if (r.type === 'hide') hidden.add(`${r.guildId}:${r.userId}`);
    if (r.type === 'unhide') hidden.delete(`${r.guildId}:${r.userId}`);
    if (r.type === 'block') blocked.add(`${r.guildId}:${r.userId}`);
    if (r.type === 'unblock') blocked.delete(`${r.guildId}:${r.userId}`);
    if (r.type === 'ban') banned.add(r.userId);
    if (r.type === 'unban') banned.delete(r.userId);
  }

  const settings = new Map();   // guildId -> the settings this server changed
  const blockWords = new Map(); // guildId -> Set of squeezed words this server blocks
  for (const r of store.readAll('settings').records) {
    if (r.type === 'set') settings.set(r.guildId, { ...(settings.get(r.guildId) || {}), [r.key]: r.value });
    if (r.type === 'blockword') {
      if (!blockWords.has(r.guildId)) blockWords.set(r.guildId, new Set());
      blockWords.get(r.guildId).add(r.word);
    }
    if (r.type === 'blockword-removed') blockWords.get(r.guildId)?.delete(r.word);
  }
  const settingsFor = guildId => ({ ...DEFAULTS, ...(settings.get(guildId) || {}) });
  const blockWordsOf = guildId => [...(blockWords.get(guildId) || [])];
  const violationFor = (text, guildId) => ruleViolation(text, blockWordsOf(guildId));
  // The text as one server shows it: custom emoji as emoji, or by name if that server turned emojis off.
  const transformFor = (text, guildId) => {
    if (settingsFor(guildId).emojis) return String(text || '');
    return String(text || '').replace(CUSTOM_EMOJI, (m, anim, name) => `:${name}:`);
  };

  const clients = new Map();
  const webhookFor = (guildId, hub) => {
    if (!clients.has(guildId)) clients.set(guildId, new WebhookClient({ id: hub.webhookId, token: hub.webhookToken }));
    return clients.get(guildId);
  };

  // Makes a new webhook in the server's chat channel and saves it. Used when the saved webhook no longer exists.
  async function repairHub(guildId, reason) {
    const hub = hubs.get(guildId);
    if (!hub) return null;
    const channel = await client.channels.fetch(hub.channelId).catch(() => null);
    if (!channel?.createWebhook) {
      log.error(`Worldchat cannot repair server ${guildId}: its chat channel is gone or cannot hold webhooks.`);
      return null;
    }
    const webhook = await channel.createWebhook({ name: 'Worldchat', reason: `Worldchat repair: ${reason}` }).catch(error => {
      log.error(`Worldchat could not repair server ${guildId}: ${error.message}`);
      return null;
    });
    if (!webhook) return null;
    hubs.set(guildId, { channelId: hub.channelId, webhookId: webhook.id, webhookToken: webhook.token });
    clients.delete(guildId);
    await store.append('hubs', { type: 'hub', guildId, channelId: hub.channelId, webhookId: webhook.id, webhookToken: webhook.token, at: new Date().toISOString() });
    log.log(`Worldchat repaired the webhook in server ${guildId} (${reason}).`);
    return hubs.get(guildId);
  }

  // Runs a webhook action. If the webhook is gone, a new one is made and the action runs once more.
  async function withHook(guildId, action) {
    const hub = hubs.get(guildId);
    if (!hub) return null;
    try {
      return await action(webhookFor(guildId, hub));
    } catch (error) {
      if (error.code !== 10015) throw error;
      const fresh = await repairHub(guildId, 'webhook unknown');
      if (!fresh) throw error;
      return action(webhookFor(guildId, fresh));
    }
  }

  // Checks that a server's webhook still exists, and repairs it if it has been deleted.
  async function checkHub(guildId) {
    const hub = hubs.get(guildId);
    if (!hub) return;
    const missing = await client.fetchWebhook(hub.webhookId).then(() => false).catch(error => error.code === 10015);
    if (missing) await repairHub(guildId, 'webhook missing at check');
  }

  const temporary = async (channel, text) => {
    const msg = await channel.send({ content: text, allowedMentions: { parse: [] } }).catch(() => null);
    if (msg) setTimeout(() => msg.delete().catch(() => {}), TEMP_MS);
  };

  // A reply is shown as a quote line above the message: > replied text
  const quoteTextFor = message => {
    if (!message.reference?.messageId) return null;
    const seq = bySource.get(message.reference.messageId) ?? byCopy.get(message.reference.messageId);
    if (!seq) return null;
    const replied = messages.get(seq);
    if (!replied) return null;
    return `> ${String(replied.text || '(no text)').replace(/\s+/g, ' ').slice(0, 200)}`;
  };

  // The text of one copy in one server: the quote (if a reply) and the message, after that server's settings.
  const contentFor = (body, quote, guildId) => {
    const plain = transformFor(body, guildId);
    const q = quote ? transformFor(quote, guildId) : null;
    return [q, plain].filter(Boolean).join('\n') || undefined;
  };

  // The buttons under each staff-log post: Ban (owner) and Mute (in the sender's server).
  const logRow = (guildId, userId) => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`worldchat:ban:${userId}`).setLabel('Ban network-wide').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`worldchat:hide:${guildId}:${userId}`).setLabel('Mute in this server').setStyle(ButtonStyle.Secondary)
  );

  async function onMessage(message) {
    if (!message.guildId || message.author.bot || message.webhookId || message.system) return;
    const hub = hubs.get(message.guildId);
    if (!hub || message.channelId !== hub.channelId) return;
    const channel = message.channel;

    if (banned.has(message.author.id)) {
      await message.delete().catch(() => {});
      return temporary(channel, `${message.author.username}, you are banned from worldchat.`);
    }
    if (Date.now() - message.author.createdTimestamp < ACCOUNT_MIN_AGE_MS) {
      return temporary(channel, `${message.author.username}, your account must be at least 7 days old to use worldchat.`);
    }
    const violation = violationFor(message.content || '', message.guildId);
    if (violation) {
      await message.delete().catch(() => {});
      return temporary(channel, `${message.author.username}: ${violation}`);
    }
    const limit = limiter.check(message.author.id);
    if (!limit.allowed) return temporary(channel, `${message.author.username}: ${limit.reason}`);
    limiter.record(message.author.id);

    const name = message.member?.displayName || message.author.globalName || message.author.username;
    const avatarURL = message.author.displayAvatarURL({ size: 128 });
    const body = message.content || '';
    const files = [...message.attachments.values()].map(a => ({ attachment: a.url, name: a.name }));
    const stickers = [...message.stickers.values()].map(s => s.id);

    counter += 1;
    const seq = counter;
    const replyBox = quoteTextFor(message);
    messages.set(seq, { guildId: message.guildId, channelId: message.channelId, messageId: message.id, quote: name, text: body, replyBox, copies: new Map() });
    bySource.set(message.id, seq);
    await store.append('messages', { type: 'msg', seq, guildId: message.guildId, channelId: message.channelId, messageId: message.id, quote: name, text: body, replyBox, at: new Date().toISOString() });

    for (const [guildId, target] of hubs) {
      if (guildId === message.guildId) continue;
      if (hidden.has(`${guildId}:${message.author.id}`)) continue;
      if (containsBlockedWord(body, blockWordsOf(guildId))) continue;
      try {
        const s = settingsFor(guildId);
        const content = contentFor(body, replyBox, guildId);
        const sendFiles = s.images ? files.slice(0, 10) : [];
        const sendStickers = s.stickers ? stickers.slice(0, 3) : [];
        if (!content && !sendFiles.length && !sendStickers.length) continue;
        const payload = { content, username: name, avatarURL, files: sendFiles, allowedMentions: { parse: [] } };
        const copy = await withHook(guildId, hook => hook.send({ ...payload, stickers: sendStickers }))
          .catch(error => {
            if (!sendStickers.length) throw error;
            log.error(`Worldchat sticker to ${guildId} failed, sent without it: ${error.message}`);
            return withHook(guildId, hook => hook.send(payload));
          });
        const now = hubs.get(guildId);
        const record = { webhookId: now.webhookId, webhookToken: now.webhookToken, messageId: copy.id };
        messages.get(seq).copies.set(guildId, record);
        byCopy.set(copy.id, seq);
        await store.append('messages', { type: 'copy', seq, guildId, ...record });
      } catch (error) {
        log.error(`Worldchat copy to ${guildId} failed: ${error.message}`);
      }
      await sleep(GAP_MS);
    }

    if (cfg.adminChannelId) {
      const ch = await client.channels.fetch(cfg.adminChannelId).catch(() => null);
      if (ch) {
        await ch.send({
          content: `**${name}** · ${message.author.username} (\`${message.author.id}\`) · ${message.guild.name} (\`${message.guildId}\`) · #${seq}`,
          components: [logRow(message.guildId, message.author.id)],
          allowedMentions: { parse: [] }
        }).catch(error => log.error(`Worldchat log failed: ${error.message}`));
      }
    }
  }

  async function onEdit(message) {
    const seq = bySource.get(message.id) ?? byCopy.get(message.id);
    if (!seq || message.author?.bot) return;
    const violation = violationFor(message.content || '', message.guildId);
    if (violation) {
      await message.delete().catch(() => {});
      return temporary(message.channel, `${message.author.username}: ${violation}`);
    }
    const entry = messages.get(seq);
    entry.text = message.content || '';
    await store.append('messages', { type: 'edit', seq, text: entry.text, at: new Date().toISOString() });
    for (const [guildId, copy] of entry.copies) {
      const hub = hubs.get(guildId);
      if (!hub) continue;
      if (containsBlockedWord(entry.text, blockWordsOf(guildId))) {
        await new WebhookClient({ id: copy.webhookId, token: copy.webhookToken }).deleteMessage(copy.messageId).catch(() => {});
        continue;
      }
      const edit = { content: contentFor(entry.text, entry.replyBox, guildId) };
      await new WebhookClient({ id: copy.webhookId, token: copy.webhookToken }).editMessage(copy.messageId, edit).catch(error => log.error(`Worldchat edit in ${guildId} failed: ${error.message}`));
      await sleep(GAP_MS);
    }
  }

  async function onDelete(message) {
    const seq = bySource.get(message.id);
    if (!seq) return;
    const entry = messages.get(seq);
    await store.append('messages', { type: 'deleted', seq, at: new Date().toISOString() });
    for (const [guildId, copy] of entry.copies) {
      const hub = hubs.get(guildId);
      if (!hub) continue;
      await new WebhookClient({ id: copy.webhookId, token: copy.webhookToken }).deleteMessage(copy.messageId).catch(error => log.error(`Worldchat delete in ${guildId} failed: ${error.message}`));
      await sleep(GAP_MS);
    }
  }

  // Every other message that shows the same post: the original, and each copy (with its server).
  const targetsFor = entry => {
    const list = [{ guildId: entry.guildId, channelId: entry.channelId, messageId: entry.messageId }];
    for (const [guildId, copy] of entry.copies) list.push({ guildId, channelId: hubs.get(guildId)?.channelId, messageId: copy.messageId });
    return list;
  };
  const fetchTarget = async t => {
    if (!t.channelId) return null;
    const ch = await client.channels.fetch(t.channelId).catch(() => null);
    return ch ? ch.messages.fetch(t.messageId).catch(() => null) : null;
  };

  // A reaction added to one post is added to every other post. Blocked users' reactions are not copied to their blocked servers.
  async function onReaction(reaction, user) {
    if (user.bot) return;
    const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
    if (!message) return;
    const seq = bySource.get(message.id) ?? byCopy.get(message.id);
    if (!seq) return;
    const entry = messages.get(seq);
    const emoji = reaction.emoji.toString();
    for (const t of targetsFor(entry)) {
      if (t.messageId === message.id || !t.channelId) continue;
      if (blocked.has(`${t.guildId}:${user.id}`)) continue;
      const target = await fetchTarget(t);
      if (target) await target.react(emoji).catch(error => log.error(`Worldchat reaction failed: ${error.message}`));
      await sleep(GAP_MS);
    }
  }

  // A reaction removed from one post is removed from every other post, once no human still has it on the original.
  async function onReactionRemove(reaction, user) {
    if (user.bot) return;
    const message = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
    if (!message) return;
    const seq = bySource.get(message.id) ?? byCopy.get(message.id);
    if (!seq) return;
    const entry = messages.get(seq);
    const emoji = reaction.emoji.toString();
    const source = await fetchTarget({ channelId: entry.channelId, messageId: entry.messageId });
    const sourceReaction = source?.reactions.resolve(emoji);
    const humans = sourceReaction ? [...(await sourceReaction.users.fetch()).values()].filter(u => !u.bot).length : 0;
    if (humans > 0) return;
    for (const t of targetsFor(entry)) {
      if (!t.channelId) continue;
      const target = await fetchTarget(t);
      const botReaction = target?.reactions.resolve(emoji);
      if (botReaction && (await botReaction.users.fetch()).has(client.user.id)) {
        await botReaction.users.remove(client.user.id).catch(error => log.error(`Worldchat reaction removal failed: ${error.message}`));
      }
      await sleep(GAP_MS);
    }
  }

  const checkAll = async () => {
    for (const guildId of [...hubs.keys()]) {
      await checkHub(guildId).catch(error => log.error(`Worldchat check failed for ${guildId}: ${error.message}`));
    }
  };
  setTimeout(() => { checkAll(); }, 30 * 1000).unref?.();
  setInterval(() => { checkAll(); }, 60 * 60 * 1000).unref?.();

  client.on('messageCreate', message => { onMessage(message).catch(error => log.error(`Worldchat failed: ${error.message}`)); });
  client.on('messageUpdate', (_old, updated) => {
    (async () => {
      const message = updated.partial ? await updated.fetch().catch(() => null) : updated;
      if (message) await onEdit(message);
    })().catch(error => log.error(`Worldchat edit failed: ${error.message}`));
  });
  client.on('messageDelete', message => { onDelete(message).catch(error => log.error(`Worldchat delete failed: ${error.message}`)); });
  client.on('messageReactionAdd', (reaction, user) => { onReaction(reaction, user).catch(error => log.error(`Worldchat reaction failed: ${error.message}`)); });
  client.on('messageReactionRemove', (reaction, user) => { onReactionRemove(reaction, user).catch(error => log.error(`Worldchat reaction removal failed: ${error.message}`)); });

  // Buttons on the staff log: Ban (owner only) and Mute in one server (that server's admins only).
  client.on('interactionCreate', async interaction => {
    if (!interaction.isButton() || !interaction.customId.startsWith('worldchat:')) return;
    const [, action, a, b] = interaction.customId.split(':');
    try {
      if (action === 'ban') {
        if (interaction.user.id !== String(config.ownerId)) {
          return interaction.reply({ content: 'Only the bot owner can ban network-wide.', flags: MessageFlags.Ephemeral });
        }
        banned.add(a);
        await store.append('moderation', { type: 'ban', userId: a, by: interaction.user.id, at: new Date().toISOString() });
        return interaction.reply({ content: `Banned \`${a}\` from worldchat across the network.`, flags: MessageFlags.Ephemeral });
      }
      if (action === 'hide') {
        const guild = await client.guilds.fetch(a).catch(() => null);
        const member = guild ? await guild.members.fetch(interaction.user.id).catch(() => null) : null;
        if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: 'You need Manage Server in that server to mute here.', flags: MessageFlags.Ephemeral });
        }
        hidden.add(`${a}:${b}`);
        await store.append('moderation', { type: 'hide', guildId: a, userId: b, by: interaction.user.id, at: new Date().toISOString() });
        return interaction.reply({ content: `Muted \`${b}\` in that server's copy of worldchat.`, flags: MessageFlags.Ephemeral });
      }
    } catch (error) {
      log.error(`Worldchat button failed: ${error.message}`);
    }
  });

  instance = {
    client, store, hubs, config: cfg, hidden, blocked, banned,
    async addHub(guildId, channelId, webhook) {
      hubs.set(guildId, { channelId, webhookId: webhook.id, webhookToken: webhook.token });
      await store.append('hubs', { type: 'hub', guildId, channelId, webhookId: webhook.id, webhookToken: webhook.token, at: new Date().toISOString() });
    },
    async removeHub(guildId) {
      hubs.delete(guildId);
      clients.delete(guildId);
      await store.append('hubs', { type: 'hub-removed', guildId, at: new Date().toISOString() });
    },
    async hide(guildId, userId, by) {
      hidden.add(`${guildId}:${userId}`);
      await store.append('moderation', { type: 'hide', guildId, userId, by, at: new Date().toISOString() });
    },
    async block(guildId, userId, by) {
      blocked.add(`${guildId}:${userId}`);
      await store.append('moderation', { type: 'block', guildId, userId, by, at: new Date().toISOString() });
    },
    async unblock(guildId, userId, by) {
      blocked.delete(`${guildId}:${userId}`);
      await store.append('moderation', { type: 'unblock', guildId, userId, by, at: new Date().toISOString() });
    },
    async unhide(guildId, userId, by) {
      hidden.delete(`${guildId}:${userId}`);
      await store.append('moderation', { type: 'unhide', guildId, userId, by, at: new Date().toISOString() });
    },
    async setSetting(guildId, key, value, by) {
      if (!SETTING_KEYS.includes(key)) throw new Error('unknown setting');
      settings.set(guildId, { ...(settings.get(guildId) || {}), [key]: value });
      await store.append('settings', { type: 'set', guildId, key, value, by, at: new Date().toISOString() });
    },
    settingsOf: guildId => settingsFor(guildId),
    async addBlockWord(guildId, word, by) {
      const clean = squeeze(word);
      if (!clean) return false;
      if (!blockWords.has(guildId)) blockWords.set(guildId, new Set());
      blockWords.get(guildId).add(clean);
      await store.append('settings', { type: 'blockword', guildId, word: clean, by, at: new Date().toISOString() });
      return true;
    },
    async removeBlockWord(guildId, word, by) {
      const clean = squeeze(word);
      if (!blockWords.get(guildId)?.has(clean)) return false;
      blockWords.get(guildId).delete(clean);
      await store.append('settings', { type: 'blockword-removed', guildId, word: clean, by, at: new Date().toISOString() });
      return true;
    },
    blockWords: guildId => blockWordsOf(guildId),
    async ban(userId, by) {
      banned.add(userId);
      await store.append('moderation', { type: 'ban', userId, by, at: new Date().toISOString() });
    },
    async unban(userId, by) {
      banned.delete(userId);
      await store.append('moderation', { type: 'unban', userId, by, at: new Date().toISOString() });
    }
  };
  log.log(`Worldchat is running. Hubs: ${hubs.size}. Admin log: ${cfg.adminChannelId ? 'on' : 'off'}.`);
  return instance;
}

module.exports = { startWorldchat, getWorldchat };
