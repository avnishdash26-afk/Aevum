'use strict';

const { randomInt, randomUUID } = require('node:crypto');
const store = require('./premiumStore');
const config = require('../config');
const EMOJIS = require('../utils/emojis');
const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');

const DAY = 24 * 60 * 60 * 1000;
const EXTENSION_LIMIT = 10 * DAY;
const LOCKOUT_MS = 60 * 60 * 1000;
const ATTEMPT_WINDOW_MS = 60 * 60 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode(existingCodes) {
  for (let tries = 0; tries < 1000; tries++) {
    let code = '';
    for (let i = 0; i < 6; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    if (!existingCodes.has(code)) return code;
  }
  throw new Error('Could not create a unique redeem code.');
}

function parseDuration(input) {
  if (typeof input !== 'string') return { ok: false, reason: 'Provide a duration such as 30d, 12h, 2w, or permanent.' };
  const raw = input.trim().toLowerCase();
  if (raw === 'permanent' || raw === 'infinite') return { ok: true, permanent: true, ms: null, label: 'Permanent' };
  const match = raw.match(/^(\d+)(s|m|h|d|w|mo|y)$/);
  if (!match) return { ok: false, reason: 'Use a positive whole duration: 30s, 15m, 2h, 7d, 2w, 1mo, 1y, or permanent.' };
  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false, reason: 'Duration must be a positive whole number.' };
  const unitMs = { s: 1000, m: 60_000, h: 3_600_000, d: DAY, w: 7 * DAY, mo: 30 * DAY, y: 365 * DAY }[match[2]];
  const ms = amount * unitMs;
  if (!Number.isSafeInteger(ms) || ms <= 0) return { ok: false, reason: 'That duration is too large.' };
  return { ok: true, permanent: false, ms, label: `${amount}${match[2]}` };
}

function activeRecord(record, now = Date.now()) {
  if (!record) return false;
  return record.permanent === true || (Number.isFinite(record.expiresAt) && record.expiresAt > now);
}

async function isPremium(guildId) {
  await store.load();
  return premiumStatus(guildId).active;
}

function premiumStatus(guildId, now = Date.now()) {
  const state = store.getState();
  const record = state.premiums[String(guildId)];
  if (!record || !activeRecord(record, now)) return { active: false, record: record || null, remainingMs: 0 };
  return { active: true, permanent: record.permanent === true, record, remainingMs: record.permanent ? Infinity : record.expiresAt - now };
}

function activationEligibility(guildId, now = Date.now()) {
  const status = premiumStatus(guildId, now);
  if (!status.active) return { ok: true, status };
  if (status.permanent) return { ok: false, status, reason: 'This server already has permanent Premium.' };
  if (status.remainingMs >= EXTENSION_LIMIT) {
    return { ok: false, status, reason: 'This server can only extend Premium when fewer than 10 days remain.' };
  }
  return { ok: true, status };
}

async function notifyGuildOwner(client, guildId, content) {
  const guild = client.guilds.cache.get(String(guildId));
  if (!guild) return false;
  try {
    const owner = await guild.fetchOwner();
    await owner.send({ content, allowedMentions: { parse: [] } });
    return true;
  } catch {
    return false;
  }
}

async function getUser(client, userId) {
  try { return await client.users.fetch(String(userId)); } catch { return null; }
}

async function addSpecialFriend(userId) {
  userId = String(userId);
  return store.update(state => {
    if (state.specialFriends[userId]?.active) return { ok: false, reason: 'already-active' };
    const codes = new Set(Object.values(state.specialFriends).filter(x => x.active && x.code).map(x => x.code));
    const code = makeCode(codes);
    state.specialFriends[userId] = { userId, active: true, code, addedAt: Date.now() };
    return { ok: true, code };
  });
}

async function removeSpecialFriend(userId) {
  userId = String(userId);
  return store.update(state => {
    if (!state.specialFriends[userId]?.active) return { ok: false, reason: 'not-active' };
    delete state.specialFriends[userId];
    for (const [id, request] of Object.entries(state.pendingApprovals)) if (request.sfId === userId) delete state.pendingApprovals[id];
    for (const [id, session] of Object.entries(state.activationSessions)) if (session.sfId === userId) delete state.activationSessions[id];
    for (const [id, request] of Object.entries(state.resetRequests)) if (request.userId === userId) delete state.resetRequests[id];
    delete state.attempts[userId];
    return { ok: true };
  });
}

async function rotateCode(userId) {
  userId = String(userId);
  return store.update(state => {
    const sf = state.specialFriends[userId];
    if (!sf?.active) return { ok: false, reason: 'not-active' };
    const codes = new Set(Object.values(state.specialFriends).filter(x => x.active && x.code && x.userId !== userId).map(x => x.code));
    sf.code = makeCode(codes);
    return { ok: true, code: sf.code };
  });
}

async function createResetRequest(userId) {
  const requestId = randomUUID();
  const result = await store.update(state => {
    if (!state.specialFriends[String(userId)]?.active) return { ok: false, reason: 'not-active' };
    const now = Date.now();
    state.resetRequests[requestId] = { requestId, userId: String(userId), createdAt: now, expiresAt: now + 120_000, messageId: null, channelId: null };
    return { ok: true, requestId, expiresAt: now + 120_000 };
  });
  return result;
}

async function attachResetMessage(requestId, message) {
  return store.update(state => {
    const request = state.resetRequests[requestId];
    if (!request) return false;
    request.messageId = message.id;
    request.channelId = message.channelId || message.channel?.id || null;
    return true;
  });
}

async function finishReset(requestId, userId, confirm) {
  const result = await store.update(state => {
    const request = state.resetRequests[requestId];
    if (!request || request.userId !== String(userId) || request.expiresAt <= Date.now()) {
      if (request && request.expiresAt <= Date.now()) delete state.resetRequests[requestId];
      return { ok: false, reason: 'expired' };
    }
    delete state.resetRequests[requestId];
    if (!confirm) return { ok: true, rejected: true };
    const sf = state.specialFriends[String(userId)];
    if (!sf?.active) return { ok: false, reason: 'not-active' };
    const codes = new Set(Object.values(state.specialFriends).filter(x => x.active && x.code && x.userId !== String(userId)).map(x => x.code));
    sf.code = makeCode(codes);
    return { ok: true, code: sf.code };
  });
  return result;
}

async function createActivationSession(userId, guildId, duration) {
  const requestId = randomUUID();
  const result = await store.update(state => {
    if (!state.specialFriends[String(userId)]?.active) return { ok: false, reason: 'not-active' };
    const eligibility = (() => {
      const rec = state.premiums[String(guildId)];
      if (!activeRecord(rec)) return { ok: true };
      if (rec.permanent) return { ok: false, reason: 'This server already has permanent Premium.' };
      if (rec.expiresAt - Date.now() >= EXTENSION_LIMIT) return { ok: false, reason: 'This server can only extend Premium when fewer than 10 days remain.' };
      return { ok: true };
    })();
    if (!eligibility.ok) return eligibility;
    const now = Date.now();
    state.activationSessions[requestId] = {
      requestId, sfId: String(userId), guildId: String(guildId), duration,
      createdAt: now, expiresAt: now + 10 * 60_000, stage: 'awaiting-code'
    };
    return { ok: true, requestId, expiresAt: now + 10 * 60_000 };
  });
  return result;
}

async function checkRedeemCode(requestId, userId, submittedCode, client) {
  const normalized = String(submittedCode || '').trim().toUpperCase();
  let leakedOwnerId = null;
  let leakedReplacement = null;
  const result = await store.update(state => {
    const session = state.activationSessions[requestId];
    const now = Date.now();
    if (!session || session.sfId !== String(userId) || session.expiresAt <= now || session.stage !== 'awaiting-code') {
      if (session && session.expiresAt <= now) delete state.activationSessions[requestId];
      return { ok: false, reason: 'expired' };
    }
    const sf = state.specialFriends[String(userId)];
    if (!sf?.active) return { ok: false, reason: 'not-active' };

    const attempt = state.attempts[String(userId)];
    if (attempt?.lockedUntil > now) return { ok: false, reason: 'locked', remainingMs: attempt.lockedUntil - now };

    if (normalized === sf.code) {
      delete state.attempts[String(userId)];
      session.stage = 'awaiting-confirmation';
      session.confirmExpiresAt = now + 120_000;
      return { ok: true, session: structuredClone(session) };
    }

    const other = Object.values(state.specialFriends).find(x => x.active && x.userId !== String(userId) && x.code === normalized);
    if (other) {
      leakedOwnerId = other.userId;
      const codes = new Set(Object.values(state.specialFriends).filter(x => x.active && x.code && x.userId !== other.userId).map(x => x.code));
      other.code = makeCode(codes);
      leakedReplacement = other.code;
    }

    const old = state.attempts[String(userId)];
    const count = old && now - old.windowStartedAt < ATTEMPT_WINDOW_MS ? old.count + 1 : 1;
    state.attempts[String(userId)] = {
      count,
      windowStartedAt: old && now - old.windowStartedAt < ATTEMPT_WINDOW_MS ? old.windowStartedAt : now,
      lockedUntil: count >= 5 ? now + LOCKOUT_MS : 0
    };
    return { ok: false, reason: count >= 5 ? 'locked' : 'invalid', remainingMs: count >= 5 ? LOCKOUT_MS : 0 };
  });

  if (leakedOwnerId && leakedReplacement) {
    const actual = await getUser(client, leakedOwnerId);
    if (actual) await actual.send({ content: `Your Special Friend redeem code was rotated for security. Your new code is: **${leakedReplacement}**`, allowedMentions: { parse: [] } }).catch(() => {});
  }
  return result;
}

async function rejectActivationSession(requestId, userId) {
  return store.update(state => {
    const session = state.activationSessions[requestId];
    if (!session || session.sfId !== String(userId)) return false;
    delete state.activationSessions[requestId];
    return true;
  });
}

async function confirmActivation(requestId, userId, client) {
  const claimed = await store.update(state => {
    const session = state.activationSessions[requestId];
    const now = Date.now();
    if (!session || session.sfId !== String(userId) || session.stage !== 'awaiting-confirmation' || session.confirmExpiresAt <= now) {
      if (session && session.confirmExpiresAt <= now) delete state.activationSessions[requestId];
      return null;
    }
    if (session.processingAt && now - session.processingAt < 60_000) return null;
    session.processingAt = now;
    return structuredClone(session);
  });
  if (!claimed) return { ok: false, reason: 'expired-or-processing' };
  const state = await store.load();
  const session = claimed;
  const sf = state.specialFriends[String(userId)];
  if (!sf?.active) return { ok: false, reason: 'not-active' };
  const guild = client.guilds.cache.get(session.guildId);
  if (!guild) return { ok: false, reason: 'guild-missing' };
  const member = await guild.members.fetch(String(userId)).catch(() => null);
  if (!member) return { ok: false, reason: 'not-member' };

  const ownerIsSf = guild.ownerId === String(userId);
  if (ownerIsSf) {
    const activation = await activatePremium(session.guildId, session.duration, userId, 'special-friend');
    if (!activation.ok) {
      await store.update(draft => { if (draft.activationSessions[requestId]) delete draft.activationSessions[requestId].processingAt; });
      return activation;
    }
    await rejectActivationSession(requestId, userId);
    return { ok: true, activated: true, guildName: guild.name, permanent: activation.permanent, expiresAt: activation.expiresAt };
  }

  const approvalId = randomUUID();
  const owner = await guild.fetchOwner().catch(() => null);
  const ownerUser = await getUser(client, config.ownerId);
  if (!ownerUser) {
    await store.update(draft => { if (draft.activationSessions[requestId]) delete draft.activationSessions[requestId].processingAt; });
    return { ok: false, reason: 'owner-unavailable' };
  }
  const durationLabel = session.duration.permanent ? 'Permanent' : session.duration.label;
  const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
  const approvalText = [
    '## Premium approval request',
    `**Server:** ${guild.name} (${guild.id})`,
    `**Requested duration:** ${durationLabel}`,
    `**Special Friend:** ${member.user.tag || member.user.username} (${member.id})`,
    `**Current server owner:** ${owner?.user?.tag || 'Unavailable'} (${guild.ownerId})`,
    '',
    'Reply directly to this message with **confirm** or **reject**.'
  ].join('\n');
  const approvalMessage = await ownerUser.send({
    components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(approvalText))],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] }
  }).catch(() => null);
  if (!approvalMessage) {
    await store.update(draft => { if (draft.activationSessions[requestId]) delete draft.activationSessions[requestId].processingAt; });
    return { ok: false, reason: 'owner-dm-failed' };
  }

  await store.update(draft => {
    const current = draft.activationSessions[requestId];
    if (!current || current.sfId !== String(userId)) return;
    draft.pendingApprovals[approvalId] = {
      requestId: approvalId,
      sfId: String(userId),
      guildId: session.guildId,
      duration: session.duration,
      createdAt: Date.now(),
      approvalMessageId: approvalMessage.id
    };
    delete draft.activationSessions[requestId];
  });
  return { ok: true, approvalPending: true, guildName: guild.name };
}

async function activatePremium(guildId, duration, activatorId, source = 'owner') {
  guildId = String(guildId);
  return store.update(state => {
    const now = Date.now();
    const existing = state.premiums[guildId];
    const active = activeRecord(existing, now);
    if (active && existing.permanent) return { ok: false, reason: 'already-permanent' };
    if (active && existing.expiresAt - now >= EXTENSION_LIMIT) return { ok: false, reason: 'extension-not-eligible' };

    let expiresAt = null;
    let permanent = Boolean(duration.permanent);
    let activatedAt = now;
    if (active && existing && !existing.permanent) activatedAt = existing.activatedAt || now;
    if (!permanent) {
      const base = active && existing && !existing.permanent ? existing.expiresAt : now;
      expiresAt = base + duration.ms;
      if (!Number.isFinite(expiresAt)) return { ok: false, reason: 'duration-too-large' };
    }
    const preserveSpecialFriendActivator = Boolean(active && existing && existing.source === 'special-friend' && source === 'owner');
    state.premiums[guildId] = {
      guildId,
      permanent,
      expiresAt,
      activatedAt,
      updatedAt: now,
      activatorId: preserveSpecialFriendActivator ? existing.activatorId : String(activatorId),
      source: preserveSpecialFriendActivator ? existing.source : source
    };
    return { ok: true, permanent, expiresAt, activatedAt, extended: Boolean(active && existing && !existing.permanent) };
  });
}

async function removePremium(guildId, reason = 'manual') {
  guildId = String(guildId);
  return store.update(state => {
    const existed = Boolean(state.premiums[guildId]);
    delete state.premiums[guildId];
    for (const [id, request] of Object.entries(state.pendingApprovals)) if (request.guildId === guildId) delete state.pendingApprovals[id];
    for (const [id, session] of Object.entries(state.activationSessions)) if (session.guildId === guildId) delete state.activationSessions[id];
    return { ok: existed, reason };
  });
}

async function handleOwnerApprovalReply(message, client) {
  if (String(message.author?.id) !== String(config.ownerId) || !message.reference?.messageId) return false;
  const decision = String(message.content || '').trim().toLowerCase();
  if (decision !== 'confirm' && decision !== 'reject') return false;
  const state = await store.load();
  const entry = Object.entries(state.pendingApprovals).find(([, request]) => request.approvalMessageId === message.reference.messageId);
  if (!entry) return false;
  const [requestId] = entry;
  const request = await store.update(draft => {
    const current = draft.pendingApprovals[requestId];
    if (!current || current.approvalMessageId !== message.reference.messageId) return null;
    const now = Date.now();
    if (current.processingAt && now - current.processingAt < 60_000) return null;
    current.processingAt = now;
    return structuredClone(current);
  });
  if (!request) {
    await message.reply('This approval request is already being processed or has been handled.').catch(() => {});
    return true;
  }

  if (decision === 'reject') {
    await store.update(draft => { delete draft.pendingApprovals[requestId]; });
    const sfUser = await getUser(client, request.sfId);
    if (sfUser) await sfUser.send({ content: `Your Premium request for server ${request.guildId} was rejected by the bot owner. Your redeem code has not changed.`, allowedMentions: { parse: [] } }).catch(() => {});
    await message.reply('Request rejected. Premium was not activated.').catch(() => {});
    return true;
  }

  const guild = client.guilds.cache.get(request.guildId);
  if (!guild) {
    await store.update(draft => { delete draft.pendingApprovals[requestId]; });
    await message.reply('This request is no longer valid because the bot is not in that server.').catch(() => {});
    return true;
  }
  const stateNow = await store.load();
  if (!stateNow.specialFriends[request.sfId]?.active) {
    await store.update(draft => { delete draft.pendingApprovals[requestId]; });
    await message.reply('This request is no longer valid because the Special Friend is no longer active.').catch(() => {});
    return true;
  }
  const member = await guild.members.fetch(request.sfId).catch(() => null);
  if (!member) {
    await store.update(draft => { delete draft.pendingApprovals[requestId]; });
    await message.reply('This request is no longer valid because the Special Friend is no longer a member of that server.').catch(() => {});
    return true;
  }
  const activation = await activatePremium(request.guildId, request.duration, request.sfId, 'special-friend');
  if (!activation.ok) {
    await store.update(draft => { delete draft.pendingApprovals[requestId]; });
    await message.reply(`Approval could not be completed: ${activation.reason}.`).catch(() => {});
    const sfUser = await getUser(client, request.sfId);
    if (sfUser) await sfUser.send({ content: `Your Premium request for ${guild.name} could not be completed because the server's Premium eligibility changed.`, allowedMentions: { parse: [] } }).catch(() => {});
    return true;
  }
  await store.update(draft => { delete draft.pendingApprovals[requestId]; });
  const sfUser = await getUser(client, request.sfId);
  if (sfUser) await sfUser.send({ content: `Premium was approved and activated for **${guild.name}** (${guild.id}).`, allowedMentions: { parse: [] } }).catch(() => {});
  await message.reply(`Premium activated for ${guild.name} (${guild.id}).`).catch(() => {});
  return true;
}

async function handleMemberRemove(client, member) {
  const state = await store.load();
  const userId = String(member.id);
  const guildId = String(member.guild.id);
  const sf = state.specialFriends[userId];
  let removeGuildPremium = false;
  if (sf?.active) {
    const record = state.premiums[guildId];
    if (record && record.activatorId === userId && record.source === 'special-friend') {
      // Account deletion/unavailability is not treated as a voluntary guild departure.
      try {
        await client.users.fetch(userId, { force: true });
        removeGuildPremium = true;
      } catch (error) {
        removeGuildPremium = false;
        if (Number(error?.code) !== 10013) console.warn('[Premium] Could not verify departing user; keeping Premium until membership can be verified.');
      }
    }
  }
  await store.update(draft => {
    for (const [id, request] of Object.entries(draft.pendingApprovals)) {
      if (request.guildId === guildId && request.sfId === userId) delete draft.pendingApprovals[id];
    }
    for (const [id, session] of Object.entries(draft.activationSessions)) {
      if (session.guildId === guildId && session.sfId === userId) delete draft.activationSessions[id];
    }
    if (removeGuildPremium) delete draft.premiums[guildId];
  });
  if (removeGuildPremium) await notifyGuildOwner(client, guildId, 'Premium has ended because the Special Friend who activated it left this server.');
}

async function handleGuildDelete(guild) {
  await store.update(state => {
    for (const [id, request] of Object.entries(state.pendingApprovals)) if (request.guildId === String(guild.id)) delete state.pendingApprovals[id];
    for (const [id, session] of Object.entries(state.activationSessions)) if (session.guildId === String(guild.id)) delete state.activationSessions[id];
    // Premium records are deliberately retained while the bot is absent.
  });
}

async function cleanup(client) {
  const now = Date.now();
  const state = await store.load();
  const invalidApprovalIds = [];
  for (const [requestId, request] of Object.entries(state.pendingApprovals)) {
    if (!client.guilds.cache.has(request.guildId) || !state.specialFriends[request.sfId]?.active) {
      invalidApprovalIds.push(requestId);
      continue;
    }
    const guild = client.guilds.cache.get(request.guildId);
    try {
      await guild.members.fetch(request.sfId);
    } catch (error) {
      if (Number(error?.code) === 10007) invalidApprovalIds.push(requestId);
    }
  }
  if (invalidApprovalIds.length) {
    await store.update(draft => { for (const requestId of invalidApprovalIds) delete draft.pendingApprovals[requestId]; });
    for (const requestId of invalidApprovalIds) {
      const request = state.pendingApprovals[requestId];
      if (request) {
        const user = await getUser(client, request.sfId);
        if (user) await user.send({ content: `Your Premium request for server ${request.guildId} is no longer valid.`, allowedMentions: { parse: [] } }).catch(() => {});
      }
    }
  }
  const expiredGuilds = Object.values(state.premiums).filter(record => !record.permanent && record.expiresAt <= now && client.guilds.cache.has(record.guildId)).map(record => record.guildId);
  await store.update(draft => {
    for (const guildId of expiredGuilds) delete draft.premiums[guildId];
    for (const [id, session] of Object.entries(draft.activationSessions)) if (session.expiresAt <= now || (session.confirmExpiresAt && session.confirmExpiresAt <= now)) delete draft.activationSessions[id];
    for (const [id, request] of Object.entries(draft.resetRequests)) if (request.expiresAt <= now) delete draft.resetRequests[id];
    for (const [id, attempt] of Object.entries(draft.attempts)) if ((!attempt.lockedUntil || attempt.lockedUntil <= now) && now - attempt.windowStartedAt > ATTEMPT_WINDOW_MS) delete draft.attempts[id];
  });
  for (const guildId of expiredGuilds) await notifyGuildOwner(client, guildId, 'Premium has expired for this server.');

  // Reconcile only memberships we can actually verify; transient fetch errors do not revoke Premium.
  const current = await store.load();
  for (const record of Object.values(current.premiums)) {
    if (record.source !== 'special-friend' || !record.activatorId || !current.specialFriends[record.activatorId]?.active) continue;
    const guild = client.guilds.cache.get(record.guildId);
    if (!guild) continue;
    try {
      await guild.members.fetch(record.activatorId);
    } catch (error) {
      if (Number(error?.code) === 10007) {
        let accountExists = false;
        try { await client.users.fetch(record.activatorId, { force: true }); accountExists = true; } catch (userError) {
          if (Number(userError?.code) !== 10013) accountExists = null;
        }
        if (accountExists === true) {
          await removePremium(record.guildId, 'special-friend-left');
          await notifyGuildOwner(client, record.guildId, 'Premium has ended because the Special Friend who activated it is no longer a member of this server.');
        }
      }
    }
  }
}


async function disableExpiredPrompts(client) {
  const state = await store.load();
  const now = Date.now();
  const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
  const prompts = [];
  for (const request of Object.values(state.resetRequests)) {
    if (request.expiresAt <= now && request.messageId) prompts.push({ userId: request.userId, messageId: request.messageId, customId: `premium:reset:${request.requestId}:`, text: '## Reset request expired\nYour current redeem code was not changed.' });
  }
  for (const session of Object.values(state.activationSessions)) {
    if (session.confirmExpiresAt && session.confirmExpiresAt <= now && session.confirmMessageId) prompts.push({ userId: session.sfId, messageId: session.confirmMessageId, customId: `premium:sf-confirm:${session.requestId}:`, text: '## Confirmation expired\nNo Premium was activated.' });
  }
  for (const prompt of prompts) {
    try {
      const user = await client.users.fetch(prompt.userId);
      const channel = await user.createDM();
      const message = await channel.messages.fetch(prompt.messageId);
      if (!JSON.stringify(message.components).includes(prompt.customId)) continue;
      await message.edit({ components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(prompt.text))], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    } catch {}
  }
}


async function schedulePendingPromptTimeouts(client) {
  const state = await store.load();
  const prompts = [];
  for (const request of Object.values(state.resetRequests)) {
    if (request.messageId) prompts.push({ userId: request.userId, messageId: request.messageId, expiresAt: request.expiresAt, customId: 'premium:reset:' + request.requestId + ':', text: '## Reset request expired\nYour current redeem code was not changed.' });
  }
  for (const session of Object.values(state.activationSessions)) {
    if (session.confirmMessageId && session.confirmExpiresAt) prompts.push({ userId: session.sfId, messageId: session.confirmMessageId, expiresAt: session.confirmExpiresAt, customId: 'premium:sf-confirm:' + session.requestId + ':', text: '## Confirmation expired\nNo Premium was activated.' });
  }
  for (const prompt of prompts) {
    const timer = setTimeout(async () => {
      try {
        const user = await client.users.fetch(prompt.userId);
        const channel = await user.createDM();
        const message = await channel.messages.fetch(prompt.messageId);
        if (!JSON.stringify(message.components).includes(prompt.customId)) return;
        const { ContainerBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
        await message.edit({ components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(prompt.text))], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
      } catch {}
    }, Math.max(0, prompt.expiresAt - Date.now()));
    timer.unref?.();
  }
}

async function startup(client) {
  await store.load();
  await disableExpiredPrompts(client);
  await schedulePendingPromptTimeouts(client);
  await cleanup(client);
  const timer = setInterval(() => cleanup(client).catch(error => console.error('[Premium] Cleanup failed:', error.message)), 60_000);
  timer.unref?.();
  return timer;
}


// ----- Premium command gate (no command file changes needed) -----
const CROSS = '<:cross:1561217960436179055>';
const PREMIUM_COMMANDS = new Set([]); // command names that require Premium in a server

function isPremiumCommand(name) {
  return PREMIUM_COMMANDS.has(String(name || '').toLowerCase());
}

async function isActiveSpecialFriend(userId) {
  await store.load();
  return Boolean(store.getState().specialFriends[String(userId)]?.active);
}

// Standard error layout: "❌ | reason" plus an optional detail line
function errorPanel(reason, detail) {
  const lines = [`${CROSS} | ${reason}`];
  if (detail) lines.push(`> ${detail}`);
  return new ContainerBuilder()
    .setAccentColor(0xED4245)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
}

function sendError(message, reason, detail) {
  return message.reply({
    components: [errorPanel(reason, detail)],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] }
  }).catch(() => null);
}

function usagePanel(title, lines) {
  return new ContainerBuilder()
    .setAccentColor(0x2B2D31)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `- ${EMOJIS.crown} **${title} Usage**\n` + lines.map(l => `> ${l}`).join('\n')));
}

function sendUsage(message, title, lines) {
  return message.reply({ components: [usagePanel(title, lines)], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => null);
}

async function sendPremiumRequired(message, commandName) {
  const detail = message.guild
    ? `\`${config.prefix}${commandName}\` needs active Premium in this server. Ask the bot owner or a Special Friend to activate it.`
    : `\`${config.prefix}${commandName}\` is only available in servers with active Premium.`;
  return sendError(message, 'Premium required', detail);
}

// Human-readable remaining time, e.g. "7d 4h remaining" or "45m remaining"
function formatRemaining(ms) {
  if (!Number.isFinite(ms)) return 'Permanent';
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (!d && m) parts.push(`${m}m`);
  if (!d && !h && !m) parts.push(`${sec}s`);
  return `${parts.join(' ')} remaining`;
}

module.exports = {
  DAY, EXTENSION_LIMIT, parseDuration, activeRecord, premiumStatus, isPremium, activationEligibility,
  addSpecialFriend, removeSpecialFriend, rotateCode, createResetRequest, attachResetMessage,
  finishReset, createActivationSession, checkRedeemCode, rejectActivationSession,
  confirmActivation, activatePremium, removePremium, handleOwnerApprovalReply,
  handleMemberRemove, handleGuildDelete, startup, notifyGuildOwner, getUser,
  isPremiumCommand, PREMIUM_COMMANDS, isActiveSpecialFriend, errorPanel, sendError,
  sendPremiumRequired, formatRemaining, sendUsage
};
