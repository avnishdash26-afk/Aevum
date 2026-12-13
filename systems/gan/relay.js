'use strict';
// Relay bookkeeping and the job runner.
// index records which original message belongs to which GAN message number (origin), and the message posted in each
// channel for that number (copy). A copy also records whether it was posted as a compact follow-up, so its edits match.
const { messageContainer } = require('../../utils/gan/containers');
const { pictureName } = require('./pictures');
const adminFeed = require('./admin-feed');

function createIndex(store) {
  const origins = new Map();   // original message ID -> { seq, channelId, guildId, discordId }
  const originIds = new Map(); // `${seq}:${channelId}` -> original message ID in that channel
  const copies = new Map();    // `${seq}:${channelId}` -> copy message ID
  const seqOfCopy = new Map(); // copy message ID -> seq (used to find the message a reply points to)
  const compact = new Map();   // `${seq}:${channelId}` -> true if the copy was a compact follow-up
  for (const r of store.readAll('index').records) {
    if (r.type === 'origin') {
      origins.set(r.messageId, { seq: r.seq, channelId: r.channelId, guildId: r.guildId, discordId: r.discordId });
      originIds.set(`${r.seq}:${r.channelId}`, r.messageId);
    }
    if (r.type === 'copy') {
      copies.set(`${r.seq}:${r.channelId}`, r.messageId);
      seqOfCopy.set(r.messageId, r.seq);
      compact.set(`${r.seq}:${r.channelId}`, r.compact === true);
    }
  }
  return {
    async addOrigin(entry) {
      origins.set(entry.messageId, { seq: entry.seq, channelId: entry.channelId, guildId: entry.guildId, discordId: entry.discordId });
      originIds.set(`${entry.seq}:${entry.channelId}`, entry.messageId);
      await store.append('index', { type: 'origin', ...entry });
    },
    async addCopy(seq, channelId, messageId, isCompact = false) {
      copies.set(`${seq}:${channelId}`, messageId);
      seqOfCopy.set(messageId, seq);
      compact.set(`${seq}:${channelId}`, isCompact);
      await store.append('index', { type: 'copy', seq, channelId, messageId, compact: isCompact });
    },
    originOf: messageId => origins.get(messageId) || null,
    originIdOf: (seq, channelId) => originIds.get(`${seq}:${channelId}`) || null,
    copyOf: (seq, channelId) => copies.get(`${seq}:${channelId}`) || null,
    seqOfCopy: messageId => seqOfCopy.get(messageId) || null,
    isCompact: (seq, channelId) => compact.get(`${seq}:${channelId}`) === true
  };
}

// Turns a queued job into a Discord action. Throws a retryable error if the copy isn't posted yet.
function createExecutor({ index, adapter, pictures = null, store = null, profiles = null, invites = null, isBusy = () => false }) {
  const notReady = () => {
    const e = new Error('message copy not posted yet');
    e.retryAfterMs = 2000;
    throw e;
  };

  // The quote's link goes to the replied message as it appears in this server: the real message if it was posted
  // here, or the bot's copy of it if it was relayed here. No link is added if that copy is not posted yet.
  const quoteFor = (p, channelId, guildId) => {
    if (!p.replyQuote) return null;
    // The link text is plain: formatting characters, invisible variation marks and line breaks are removed, so the link always renders.
    const label = String(p.replyQuote)
      .replace(/[\uFE0E\uFE0F\u200B-\u200D\uFEFF]/g, '')
      .replace(/[\[\]()\\*_~|`<>{}]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'message';
    const id = p.replyToSeq != null ? (index.copyOf(p.replyToSeq, channelId) || index.originIdOf(p.replyToSeq, channelId)) : null;
    return id && guildId ? `[${label}](https://discord.com/channels/${guildId}/${channelId}/${id})` : label;
  };

  // A full message carries its robot picture as a file. A compact follow-up has no picture.
  // If a picture cannot be made, the message is still sent without one.
  const render = async (p, isCompact, channelId, guildId) => {
    let picture = null;
    if (!isCompact && pictures) picture = await pictures.get(p.anonId).catch(() => null);
    return {
      container: messageContainer({
        ...p,
        replyQuote: quoteFor(p, channelId, guildId),
        thumb: picture ? pictureName(p.anonId) : null,
        compact: isCompact
      }),
      files: picture ? [{ attachment: picture, name: pictureName(p.anonId) }] : []
    };
  };

  // Discord's "Missing Permissions" error (code 50013) means the bot cannot attach a picture in that channel.
  const isPermissionError = error => error?.code === 50013 || /Missing Permissions/i.test(error?.message || '');
  // The same message without its picture, used when the picture cannot be attached.
  const plainRender = (p, isCompact, channelId, guildId) => ({
    container: messageContainer({ ...p, replyQuote: quoteFor(p, channelId, guildId), thumb: null, compact: isCompact }),
    files: []
  });

  return async function execute(job) {
    const p = job.payload;
    switch (job.action) {
      case 'send': {
        const isCompact = Boolean(p.compact);
        let { container, files } = await render(p, isCompact, job.channelId, p.targetGuildId);
        let id;
        try {
          id = await adapter.sendContainer(job.channelId, container, files);
        } catch (error) {
          if (files.length === 0 || !isPermissionError(error)) throw error;
          ({ container, files } = plainRender(p, isCompact, job.channelId, p.targetGuildId));
          id = await adapter.sendContainer(job.channelId, container, files);
        }
        return index.addCopy(p.seq, job.channelId, id, isCompact);
      }
      case 'edit': {
        const id = index.copyOf(p.seq, job.channelId);
        if (!id) notReady();
        const isCompact = index.isCompact(p.seq, job.channelId);
        let { container, files } = await render(p, isCompact, job.channelId, p.targetGuildId);
        try {
          return await adapter.editContainer(job.channelId, id, container, files);
        } catch (error) {
          if (files.length === 0 || !isPermissionError(error)) throw error;
          ({ container, files } = plainRender(p, isCompact, job.channelId, p.targetGuildId));
          return adapter.editContainer(job.channelId, id, container, files);
        }
      }
      case 'delete': {
        const id = index.copyOf(p.seq, job.channelId);
        if (!id) notReady();
        return adapter.deleteMessage(job.channelId, id);
      }
      case 'admin-send': {
        const id = await adapter.sendContainer(job.channelId, adminFeed.original(p));
        return index.addCopy(p.seq, job.channelId, id);
      }
      case 'admin-refresh': {
        // Refreshes an old admin post with the latest name, server name and invite. Waits while the queue has other work.
        if (isBusy()) {
          const e = new Error('queue busy');
          e.retryAfterMs = 60000;
          throw e;
        }
        const id = index.copyOf(p.seq, job.channelId);
        if (!id || !store || !profiles) return;
        const sent = store.readAll('events').records.filter(e => e.type === 'sent' && e.seq === p.seq).pop();
        if (!sent || !sent.admin) return;
        const d = sent.admin;
        const current = {
          username: profiles.current(d.discordId, 'username'),
          display: profiles.current(d.discordId, 'display'),
          guildName: profiles.currentGuild(d.guildId),
          inviteUrl: invites ? invites.current(d.guildId) : null
        };
        return adapter.editContainer(job.channelId, id, adminFeed.original({ ...d, text: sent.text, anonId: sent.anonId, seq: p.seq, current }), []);
      }
      case 'admin-note': {
        // Under the original admin post: never edits or removes anything already posted.
        await adapter.sendContainer(job.channelId, adminFeed.note(p));
        return;
      }
      default:
        throw new Error(`unknown job ${job.action}`);
    }
  };
}

module.exports = { createIndex, createExecutor };
