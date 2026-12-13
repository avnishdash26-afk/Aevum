'use strict';
// The path every GAN message takes: checks, filter, record, then relay to the other GAN servers and the admin feed.
// It never touches Discord directly. It uses the adapter (Discord actions) and the queue (sends), so it can be tested alone.
const { analyze } = require('../../utils/gan/filter');
const { accountOldEnough } = require('../../utils/gan/identity');
const { colorFor, timeOf } = require('../../utils/gan/containers');
const { createRateLimiter } = require('../../utils/gan/rate-limit');

const REPLY_QUOTE_CHARS = 120;

function createPipeline(deps) {
  const { store, identities, acceptance, queue, servers, adapter, status, index, color = 0x5865F2, adminChannelId, analyzeText = analyze } = deps;
  const limiter = deps.limiter || createRateLimiter();
  const hooks = deps.hooks || {};
  const profiles = deps.profiles || null;
  const invites = deps.invites || null;
  // The server invite for a post, or null if the bot cannot make one.
  const inviteFor = async (guildId, channelId) => (invites ? invites.forGuild(guildId, channelId) : null);
  const adminInfo = deps.adminInfo || (() => ({}));
  const editCounts = new Map();
  for (const r of store.readAll('events').records) {
    if (r.type === 'edited') editCounts.set(r.seq, (editCounts.get(r.seq) || 0) + 1);
  }

  // Posts a new note under the original in the admin channel. Nothing already posted is changed.
  const noteOn = async (anonId, title, lines = [], body = null, footer = null, where = null) => {
    if (!adminChannelId) return;
    const inviteUrl = where ? await inviteFor(where.guildId, where.channelId) : null;
    return queue.enqueue({ channelId: adminChannelId, action: 'admin-note', payload: { anonId, title, lines, body, footer, inviteUrl } });
  };
  const anonOf = discordId => identities.anonFor(discordId) || 'Not registered';
  const filterLine = analysis => `Filter: ${analysis.decision}, score ${analysis.score}${analysis.reasons.length ? ` (${analysis.reasons.map(r => r.label).join('; ')})` : ''}`;

  // Everything the registration post shows about a new account, from its first attempt.
  function registrationDetails(msg, anonId) {
    return {
      anonId,
      colour: '#' + colorFor(anonId).toString(16).padStart(6, '0'),
      discordId: msg.discordId,
      authorName: msg.authorName || null,
      displayName: msg.displayName || null,
      avatarUrl: msg.avatarUrl || null,
      accountCreated: msg.accountCreatedMs ? new Date(msg.accountCreatedMs).toISOString().slice(0, 10) : 'unknown',
      accountAgeDays: msg.accountCreatedMs ? Math.floor((Date.now() - msg.accountCreatedMs) / 86400000) : 'unknown',
      guildId: msg.guildId,
      guildName: msg.guildName || null,
      channelId: msg.channelId,
      channelName: msg.channelName || null,
      firstMessage: msg.content,
      jumpUrl: msg.jumpUrl || null,
      at: new Date().toISOString(),
      unix: Math.floor(Date.now() / 1000)
    };
  }

  // Everything the admin channel shows about a message, at the moment it is sent.
  function detailsFor(msg, seq, analysis, replyToSeq) {
    const info = adminInfo(msg.discordId) || {};
    const replyTo = replyToSeq != null
      ? { seq: replyToSeq, anonId: anonOf(authors.get(replyToSeq)), discordId: authors.get(replyToSeq) || null, text: texts.get(replyToSeq) || '' }
      : null;
    return {
      seq,
      messageId: msg.messageId,
      at: new Date().toISOString(),
      discordId: msg.discordId,
      guildId: msg.guildId,
      channelId: msg.channelId,
      authorName: msg.authorName || null,
      displayName: msg.displayName || null,
      accountCreated: msg.accountCreatedMs ? new Date(msg.accountCreatedMs).toISOString().slice(0, 10) : 'unknown',
      accountAgeDays: msg.accountCreatedMs ? Math.floor((Date.now() - msg.accountCreatedMs) / 86400000) : 'unknown',
      guildName: msg.guildName || null,
      channelName: msg.channelName || null,
      jumpUrl: msg.jumpUrl || null,
      avatarUrl: msg.avatarUrl || null,
      unix: Math.floor(Date.now() / 1000),
      filter: { decision: analysis.decision, score: analysis.score, reasons: analysis.reasons.map(r => r.label) },
      replyTo,
      joinedAt: (identities.registeredAt ? identities.registeredAt(msg.discordId) || '' : '').slice(0, 10) || null,
      acceptedAt: acceptance.acceptedAt ? acceptance.acceptedAt(msg.discordId) : null,
      statusLine: info.statusLine || null,
      reportCount: info.reportCount ?? 0,
      punishmentCount: info.punishmentCount ?? 0,
      profile: info.profile || null,
      memberJoinedAt: msg.memberJoinedAt || null,
      roleCount: msg.roleCount ?? null
    };
  }

  // Message numbers and the text of each message, loaded from the saved events.
  const texts = new Map();
  const authors = new Map();
  let lastSeq = 0;
  for (const r of store.readAll('events').records) {
    if (r.type === 'sent') {
      texts.set(r.seq, r.text);
      authors.set(r.seq, r.discordId);
      lastSeq = Math.max(lastSeq, r.seq);
    }
  }
  const blocks = deps.blocks || null;

  // Where each GAN message was first posted, and the quote shown for its reply (if any).
  const origins = new Map();
  const quotes = new Map();
  const replySeqs = new Map();
  for (const r of store.readAll('events').records) {
    if (r.type === 'sent') {
      origins.set(r.seq, { guildId: r.guildId, channelId: r.channelId, messageId: r.messageId });
      if (r.replyQuote !== undefined) quotes.set(r.seq, r.replyQuote);
      if (r.replyToSeq != null) replySeqs.set(r.seq, r.replyToSeq);
    }
  }

  // A follow-up is compact when the same person posts again within 7 minutes (Discord's own grouping time),
  // and it replies to the same message as the group, or neither replies.
  const COMPACT_MS = 7 * 60 * 1000;
  const lastByChannel = new Map();
  // A plain message continues the group. A reply continues it only if it replies to the group's reply target.
  // A reply to a different message starts a new group. The group keeps the first reply target it gets.
  const compactFor = (channelId, discordId, nowMs, replyTo = null) => {
    const last = lastByChannel.get(channelId);
    const sameAuthor = Boolean(last && last.discordId === discordId && nowMs - last.at <= COMPACT_MS);
    const continues = sameAuthor && (replyTo == null || replyTo === last.groupTarget);
    const groupTarget = continues ? (replyTo ?? last.groupTarget ?? null) : (replyTo ?? null);
    lastByChannel.set(channelId, { discordId, at: nowMs, groupTarget });
    return continues;
  };
  const nowStamp = () => timeOf(new Date().toISOString());

  // The real account behind a Discord message: the user's original, or the bot copy of a GAN message.
  function authorOf(messageId) {
    const origin = index.originOf(messageId);
    if (origin) return origin.discordId;
    const seq = index.seqOfCopy(messageId);
    return seq != null ? authors.get(seq) || null : null;
  }

  const DM = {
    tooNew: 'Your Discord account must be at least 3 months old to use GAN.',
    banned: 'You are banned from GAN. Your message was not sent.',
    muted: 'You are muted in GAN right now. Your message was not sent.',
    blocked: reasons => `Your message was not sent. It broke these rules: ${reasons.join('; ')}.`,
  };

  // Refuses a message. A blocked message stays in its own channel but is never relayed. Other refusals remove it.
  async function reject(msg, reason, dmText, text = msg.content, { keepInOrigin = false } = {}) {
    if (!keepInOrigin) await adapter.deleteMessage(msg.channelId, msg.messageId).catch(() => {});
    await adapter.temporary(msg.channelId, `${msg.displayName || msg.authorName || 'User'}: ${dmText}`).catch(() => {});
    await store.append('events', { type: 'rejected', reason, discordId: msg.discordId, guildId: msg.guildId, channelId: msg.channelId, messageId: msg.messageId, text, at: new Date().toISOString() });
    await noteOn(anonOf(msg.discordId), `Refused: ${reason}`, [`Real account ${msg.discordId}`, `Sent ${nowStamp()}`, `Channel ${msg.channelId}`], text, null, null, { guildId: msg.guildId, channelId: msg.channelId }).catch(() => {});
    return { status: 'rejected', reason };
  }

  // Sends the message to the other GAN servers and the admin feed. The origin server keeps the user's own message.
  async function publish(msg, anonId, analysis) {
    lastSeq += 1;
    const seq = lastSeq;
    // A reply can point at a bot copy or at the user's original message in its own server.
    const replyToSeq = msg.replyToMessageId ? (index.seqOfCopy(msg.replyToMessageId) ?? index.originOf(msg.replyToMessageId)?.seq ?? null) : null;
    // The quote is the replied text only. The link is added per server when each copy is posted.
    const replyQuote = replyToSeq != null && texts.has(replyToSeq) ? texts.get(replyToSeq).slice(0, REPLY_QUOTE_CHARS) : null;
    const at = new Date().toISOString();
    texts.set(seq, msg.content);
    authors.set(seq, msg.discordId);
    origins.set(seq, { guildId: msg.guildId, channelId: msg.channelId, messageId: msg.messageId });
    quotes.set(seq, replyQuote);
    const adminDetails = detailsFor(msg, seq, analysis, replyToSeq);
    await store.append('events', { type: 'sent', seq, anonId, discordId: msg.discordId, guildId: msg.guildId, channelId: msg.channelId, messageId: msg.messageId, text: msg.content, replyToSeq, replyQuote, flagged: analysis.decision === 'flag', at, admin: adminDetails });
    await index.addOrigin({ seq, messageId: msg.messageId, channelId: msg.channelId, guildId: msg.guildId, discordId: msg.discordId });
    if (analysis.decision === 'flag') {
      await store.append('review', { seq, anonId, discordId: msg.discordId, text: msg.content, score: analysis.score, reasons: analysis.reasons.map(r => r.label), at });
      await hooks.onFlagged?.({ seq, anonId, discordId: msg.discordId, text: msg.content, analysis, at: new Date().toISOString(), inviteUrl: await inviteFor(msg.guildId, msg.channelId) });
    }
    const payload = { seq, anonId, text: msg.content, replyQuote, replyToSeq, at, color };
    // The message stays in its own server, so that server is skipped.
    for (const [guildId, channelId] of Object.entries(servers.getServers())) {
      if (guildId === msg.guildId) continue;
      await queue.enqueue({ channelId, action: 'send', payload: { ...payload, compact: compactFor(channelId, msg.discordId, Date.now(), replyToSeq), targetGuildId: guildId } });
    }
    if (adminChannelId) {
      await queue.enqueue({ channelId: adminChannelId, action: 'admin-send', payload: { ...payload, ...adminDetails, inviteUrl: await inviteFor(msg.guildId, msg.channelId) } });
    }
    return { status: 'sent', seq };
  }

  // A new message in a GAN channel.
  async function onMessage(msg) {
    // Messages in a thread under the GAN channel count as part of that channel.
    // The GAN channel can be the channel itself, or a thread under it, or the parent of a thread.
    const ganChannel = servers.getChannel(msg.guildId);
    const inGan = ganChannel === msg.channelId || (msg.gateChannelId && ganChannel === msg.gateChannelId);
    if (!inGan) {
      if (msg.gateChannelId) console.log(`GAN thread message ignored: GAN channel in server ${msg.guildId} is ${ganChannel || 'not set'}, thread ${msg.channelId} is under ${msg.gateChannelId}`);
      return { status: 'ignored' };
    }
    // Every first attempt is registered, even a refused one, so the registration channel sees it.
    const registration = await identities.register(msg.discordId);
    // Name, avatar and server-name changes. Avatar changes are logged; name and server changes refresh the old admin posts.
    if (profiles) {
      for (const change of await profiles.observe(msg)) {
        if (change.kind === 'avatar') {
          await adapter.logAvatar?.({ ...change, anonId: registration.anonId, username: msg.authorName || 'unknown' })
            .catch(error => console.error(`GAN avatar log failed: ${error.message}`));
        }
      }
    }
    if (registration.isNew && adapter.notifyRegistration) {
      await adapter.notifyRegistration({ ...registrationDetails(msg, registration.anonId), inviteUrl: await inviteFor(msg.guildId, msg.channelId) }).catch(() => {});
    }
    if (!accountOldEnough(msg.accountCreatedMs)) return reject(msg, 'account-too-new', DM.tooNew);
    const state = status(msg.discordId);
    if (state.banned) return reject(msg, 'banned', DM.banned);
    if (state.muted) return reject(msg, 'muted', DM.muted);

    // Rate limit, per real account across all GAN servers. Over the limit, the message is removed and the user is told how long to wait.
    const limit = limiter.check(msg.discordId);
    if (!limit.allowed) {
      const wait = Math.ceil(limit.waitMs / 1000);
      return reject(msg, 'rate-limited', `${limit.reason} Try again in ${wait} second(s).`);
    }
    limiter.record(msg.discordId);

    // Mutual blocks: a reply between two accounts where one has blocked the other is not relayed.
    if (blocks && msg.replyToMessageId) {
      const target = authorOf(msg.replyToMessageId);
      if (target && blocks.between(msg.discordId, target)) {
        return reject(msg, 'blocked-pair', 'You cannot reply to this person, because one of you has blocked the other.', msg.content, { keepInOrigin: true });
      }
    }

    const anonId = registration.anonId;

    if (msg.hasBlockedMedia) {
      return reject(msg, 'media', 'Attachments, embeds and custom server stickers are not allowed in GAN. Only Discord built-in stickers are.', msg.content, { keepInOrigin: true });
    }

    const analysis = analyzeText(msg.content);
    if (analysis.decision === 'block') {
      return reject(msg, 'blocked', DM.blocked(analysis.reasons.map(r => r.label)), msg.content, { keepInOrigin: true });
    }

    if (!acceptance.hasAccepted(msg.discordId)) {
      await acceptance.hold(msg);
      await adapter.askAcceptance(msg.discordId, { messageId: msg.messageId, text: msg.content, anonId }).catch(error => console.error(`GAN accept prompt not sent to ${msg.discordId}: ${error.message}`));
      await noteOn(anonId, 'Waiting for acceptance', [`Real account ${msg.discordId}`, `Channel ${msg.channelId}`], msg.content, null, null, { guildId: msg.guildId, channelId: msg.channelId }).catch(() => {});
      return { status: 'held' };
    }

    return publish(msg, anonId, analysis);
  }

  // The user clicked Accept on a held message: it is sent to the other servers now.
  async function onAccept(discordId, messageId) {
    const held = acceptance.findHeld(discordId, messageId);
    if (!held) return { status: 'nothing-held' };
    await acceptance.accept(discordId);
    await acceptance.resolveHold(held.messageId, 'accepted');
    await noteOn(anonOf(discordId), 'Accepted by the user', [`Real account ${discordId}`, `Held since ${timeOf(held.at)}`], held.text, null, null, { guildId: held.guildId, channelId: held.channelId }).catch(() => {});
    const analysis = analyzeText(held.text);
    if (analysis.decision === 'block') return { status: 'blocked-on-accept' };
    const identity = await identities.register(discordId);
    return publish({ guildId: held.guildId, channelId: held.channelId, messageId: held.messageId, discordId, content: held.text, replyToMessageId: null, accountCreatedMs: held.accountCreatedMs, authorName: held.authorName, displayName: held.displayName, guildName: held.guildName, channelName: held.channelName, jumpUrl: held.jumpUrl, avatarUrl: held.avatarUrl }, identity.anonId, analysis);
  }

  // The user clicked Reject: the message is never relayed.
  async function onReject(discordId, messageId) {
    const held = acceptance.findHeld(discordId, messageId);
    if (!held) return { status: 'nothing-held' };
    await acceptance.resolveHold(held.messageId, 'rejected');
    await noteOn(anonOf(discordId), 'Rejected by the user', [`Real account ${discordId}`, `Held since ${timeOf(held.at)}`], held.text, null, null, { guildId: held.guildId, channelId: held.channelId }).catch(() => {});
    return { status: 'rejected-by-user' };
  }

  // The user edited a message in their own server.
  async function onEdit(msg) {
    const origin = index.originOf(msg.messageId);
    if (!origin) {
      // A held first message was edited: the newest text is the one sent on Accept.
      const held = acceptance.findHeld(msg.discordId, msg.messageId);
      if (!held) return { status: 'ignored' };
      const analysis = analyzeText(msg.content);
      if (analysis.decision === 'block') {
        await acceptance.resolveHold(msg.messageId, 'rejected-edit');
        await adapter.temporary(msg.channelId, DM.blocked(analysis.reasons.map(r => r.label))).catch(() => {});
        return { status: 'held-edit-blocked' };
      }
      await acceptance.updateHold(msg);
      await noteOn(anonOf(msg.discordId), 'Held message edited', [`Real account ${msg.discordId}`, `Changed ${nowStamp()}`], msg.content, null, null, { guildId: msg.guildId, channelId: msg.channelId }).catch(() => {});
      return { status: 'held-edit-saved' };
    }
    const analysis = analyzeText(msg.content);
    if (analysis.decision === 'block') {
      // The edited message stays in its channel, but the edit is not relayed to other servers.
      await adapter.temporary(msg.channelId, DM.blocked(analysis.reasons.map(r => r.label))).catch(() => {});
      await store.append('events', { type: 'edit-rejected', seq: origin.seq, discordId: msg.discordId, text: msg.content, at: new Date().toISOString() });
      await noteOn(anonOf(origin.discordId), `Edit refused on message #${origin.seq}`, [filterLine(analysis), `Real account ${msg.discordId}`], msg.content, null, null, { guildId: origin.guildId, channelId: origin.channelId }).catch(() => {});
      return { status: 'edit-rejected' };
    }
    const previous = texts.get(origin.seq) || '';
    texts.set(origin.seq, msg.content);
    const editNumber = (editCounts.get(origin.seq) || 0) + 1;
    editCounts.set(origin.seq, editNumber);
    await store.append('events', { type: 'edited', seq: origin.seq, discordId: msg.discordId, text: msg.content, at: new Date().toISOString() });
    await hooks.onEdited?.(origin.seq, msg.content, new Date().toISOString());
    const payload = { seq: origin.seq, anonId: identities.anonFor(origin.discordId), text: msg.content, at: new Date().toISOString(), color, replyQuote: quotes.get(origin.seq) || null, replyToSeq: replySeqs.get(origin.seq) ?? null };
    for (const [guildId, channelId] of Object.entries(servers.getServers())) {
      if (guildId === origin.guildId) continue;
      await queue.enqueue({ channelId, action: 'edit', payload: { ...payload, targetGuildId: guildId } });
    }
    await noteOn(anonOf(origin.discordId), `Edit #${editNumber} of message #${origin.seq}`, [`Changed ${nowStamp()}`, `Edited by real account ${origin.discordId}`, filterLine(analysis), `Previous text: ${previous.slice(0, 300)}`], msg.content, null, null, { guildId: origin.guildId, channelId: origin.channelId }).catch(() => {});
    return { status: 'edited', seq: origin.seq };
  }

  // The user deleted a message in their own server.
  async function onDelete(messageId, channelId) {
    const origin = index.originOf(messageId);
    if (!origin) return { status: 'ignored' };
    await store.append('events', { type: 'deleted', seq: origin.seq, discordId: origin.discordId, at: new Date().toISOString() });
    await hooks.onDeleted?.(origin.seq, new Date().toISOString());
    for (const [guildId, copyChannel] of Object.entries(servers.getServers())) {
      if (guildId === origin.guildId) continue;
      await queue.enqueue({ channelId: copyChannel, action: 'delete', payload: { seq: origin.seq } });
    }
    await noteOn(anonOf(origin.discordId), `Message #${origin.seq} deleted`, [`Deleted ${nowStamp()}`, `By real account ${origin.discordId}`], texts.get(origin.seq) || '', null, null, { guildId: origin.guildId, channelId: origin.channelId }).catch(() => {});
    return { status: 'deleted', seq: origin.seq };
  }

  return { onMessage, onAccept, onReject, onEdit, onDelete, authorOf, lastSeq: () => lastSeq };
}

module.exports = { createPipeline, REPLY_QUOTE_CHARS };
