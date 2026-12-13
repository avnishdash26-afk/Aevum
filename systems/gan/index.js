'use strict';
// GAN start-up. Connects storage, the send queue, the Discord events, the buttons and forms, /gan pending, invites,
// the robot pictures, the name and server history, the old-post refresh, and the hourly disk and invite checks.
// Called once from the main index.js: startGan(client).
const path = require('path');
const { MessageFlags, StickerType } = require('discord.js');
const config = require('../../config');
const { getPrefix } = require('../../utils/prefixStore');
const { createStore } = require('../../utils/gan/storage');
const { createServerConfig, loadEnvChannels } = require('../../utils/gan/config');
const { createIdentities } = require('../../utils/gan/identity');
const { createAudit } = require('../../utils/gan/audit');
const { createQueue } = require('../../utils/gan/queue');
const { checkDisk } = require('../../utils/gan/disk');
const { notice, timeOf, COMPONENTS_V2_FLAG } = require('../../utils/gan/containers');
const { createPipeline } = require('./pipeline');
const { createAcceptance } = require('./acceptance');
const { createIndex, createExecutor } = require('./relay');
const { createAdapter } = require('./discord-adapter');
const { createReports, resolveTarget } = require('./reports');
const { createModeration } = require('./moderation');
const { createHelpers } = require('./helpers');
const { createDecisions } = require('./decisions');
const { createBlocks } = require('./blocks');
const { createInvites } = require('./invites');
const { createPictures } = require('./pictures');
const { createProfiles } = require('./profiles');
const { RESULT_TEXT } = require('./texts');

const DISK_CHECK_MS = 60 * 60 * 1000;
const INVITE_CHECK_MS = 60 * 60 * 1000;
const REFRESH_CHECK_MS = 30 * 1000;
const IDLE_MS = 60 * 1000;
const REFRESH_BATCH = 10;

let instance = null;
const getGan = () => instance;

// What the admin channel shows about a sender: status, reports against them, and the profile counts.
function buildAdminInfo({ store, moderation, reports }) {
  return id => {
    const state = moderation.statusOf(id);
    const events = store.readAll('events').records.filter(e => e.discordId === id);
    const sent = events.filter(e => e.type === 'sent');
    const times = events.map(e => e.at).filter(Boolean).sort();
    const history = moderation.historyFor(id);
    const serverIds = [...new Set(sent.map(e => e.guildId))];
    return {
      statusLine: state.active.map(p => `${p.kind} ${p.id}`).join(', ') || null,
      reportCount: reports.list().filter(r => r.reportedDiscordId === id).length,
      punishmentCount: history.length,
      profile: {
        messagesSent: sent.length,
        refused: events.filter(e => e.type === 'rejected').length,
        held: events.filter(e => e.type === 'held').length,
        edits: events.filter(e => e.type === 'edited').length,
        deletes: events.filter(e => e.type === 'deleted').length,
        serverCount: serverIds.length,
        serverIds: serverIds.slice(0, 5),
        channelCount: new Set(sent.map(e => e.channelId)).size,
        firstSeen: times[0] || null,
        lastSeen: times[times.length - 1] || null,
        reportsFiled: reports.list().filter(r => r.reporterDiscordId === id).length,
        warnings: history.filter(p => p.kind === 'warn').length,
        mutes: history.filter(p => p.kind === 'mute').length,
        bans: history.filter(p => p.kind === 'tempban' || p.kind === 'permban').length
      }
    };
  };
}

// A message is refused only for attachments and custom server stickers. Links are allowed.
function hasBlockedMedia(message) {
  return message.attachments.size > 0
    || [...message.stickers.values()].some(s => s.type !== StickerType.Standard);
}

// The message details the pipeline needs, taken from a Discord message.
function messageDetails(message) {
  return {
    guildId: message.guildId,
    channelId: message.channelId,
    messageId: message.id,
    discordId: message.author.id,
    accountCreatedMs: message.author.createdTimestamp,
    content: message.content,
    replyToMessageId: message.reference?.messageId || null,
    hasBlockedMedia: hasBlockedMedia(message),
    authorName: message.author.username,
    displayName: message.author.globalName || message.member?.displayName || null,
    guildName: message.guild?.name || null,
    channelName: message.channel?.name || null,
    jumpUrl: message.url,
    gateChannelId: message.channel?.isThread?.() ? message.channel.parentId : message.channelId,
    memberJoinedAt: message.member?.joinedAt ? message.member.joinedAt.toISOString() : null,
    roleCount: message.member ? message.member.roles.cache.size : null,
    avatarHash: message.author.avatar || null,
    avatarUrl: message.author.displayAvatarURL({ size: 128 })
  };
}

async function startGan(client, { dataDir = path.join(process.cwd(), 'anonymous-messages'), env = process.env, log = console } = {}) {
  // Settings from .env. GAN stays off until the four required channels are set. The avatar channel is optional.
  const envCheck = loadEnvChannels(env);
  if (!envCheck.ok) {
    log.error(`GAN is off until .env is fixed: ${envCheck.problems.join('; ')}`);
    return null;
  }
  const channels = envCheck.channels;

  // Storage and the records.
  const store = createStore({ dir: dataDir });
  const servers = createServerConfig(dataDir);
  const identities = createIdentities(store);
  const acceptance = createAcceptance(store);
  const index = createIndex(store);
  const audit = createAudit(store);
  const blocks = createBlocks(store);
  const profiles = createProfiles(store);

  // Discord-facing helpers.
  const adapter = createAdapter(client, channels, log);
  const invites = createInvites(client, store, log);
  const pictures = createPictures({ dataDir });

  // Reports, moderation and the forms that act on them.
  const reports = createReports({ store, adapter, reportChannelId: channels.report, reviewChannelId: channels.review });
  const moderation = createModeration({ store });
  const helpers = createHelpers({ store, ownerId: config.ownerId });
  const decisions = createDecisions({ reports, moderation, helpers, adapter, audit, ownerId: config.ownerId, log });

  // Sending. The executor runs each job, and the queue keeps the order per channel and survives restarts.
  // lastJobAt tells the refresh when the queue has been quiet.
  let lastJobAt = 0;
  const executor = createExecutor({
    index, adapter, pictures, store, profiles, invites,
    isBusy: () => queue.pending() > 1
  });
  const queue = createQueue({
    dir: dataDir,
    send: async job => {
      lastJobAt = Date.now();
      return executor(job);
    },
    onFailed: (job, error) => log.error(`GAN relay failed for ${job.action} in ${job.channelId}: ${error.message}`)
  });

  const adminInfo = buildAdminInfo({ store, moderation, reports });
  const pipeline = createPipeline({
    store, identities, acceptance, queue, servers, adapter, index,
    status: id => moderation.statusOf(id),
    adminChannelId: channels.admin,
    blocks,
    adminInfo,
    invites,
    profiles,
    hooks: {
      onEdited: reports.onEdited,
      onDeleted: reports.onDeleted,
      onFlagged: f => reports.fileReview(f)
    }
  });
  queue.resume();

  instance = {
    pipeline, servers, identities, acceptance, audit, store, queue, reports, adapter,
    moderation, helpers, blocks, dataDir, invites, pictures, profiles,
    reportChannelId: channels.report,
    resolveTarget: messageId => resolveTarget(messageId, index, store)
  };

  // Messages.
  client.on('messageCreate', async message => {
    if (message.author.bot || message.system || !message.guildId) return;
    // Commands belong to the command file. Each server can have its own prefix, so check that server's prefix.
    if (message.content.toLowerCase().startsWith(`${getPrefix(message.guildId)}gan`)) return;
    const details = messageDetails(message);
    if (message.channel?.isThread?.()) {
      log.log(`GAN thread message: thread ${message.channelId} under ${details.gateChannelId}, server ${message.guildId}`);
    }
    await pipeline.onMessage(details)
      .catch(error => log.error('GAN message failed:', error.message));
  });

  client.on('messageUpdate', async (_old, updated) => {
    const message = updated.partial ? await updated.fetch().catch(() => null) : updated;
    if (!message || message.author?.bot || !message.guildId) return;
    await pipeline.onEdit({
      guildId: message.guildId,
      channelId: message.channelId,
      messageId: message.id,
      discordId: message.author.id,
      content: message.content
    }).catch(error => log.error('GAN edit failed:', error.message));
  });

  client.on('messageDelete', async message => {
    await pipeline.onDelete(message.id, message.channelId)
      .catch(error => log.error('GAN delete failed:', error.message));
  });

  // The history of a username, display name or server name, from an admin post button.
  async function showHistory(interaction, seqText, kind) {
    const seq = Number(seqText);
    const sent = store.readAll('events').records.filter(e => e.type === 'sent' && e.seq === seq).pop();
    if (!sent) {
      await interaction.reply({ content: 'That message was not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    const isServer = kind === 'server';
    const list = isServer ? profiles.historyGuild(sent.guildId) : profiles.historyOf(sent.discordId, kind);
    const title = isServer
      ? `Server name history for ${sent.guildId}`
      : `${kind === 'username' ? 'Username' : 'Display name'} history for ${sent.discordId}`;
    const body = list.length
      ? list.slice().reverse().map(e => `• ${e.value} — from ${timeOf(e.from)} till ${e.till ? timeOf(e.till) : 'now (current)'}`).join('\n')
      : 'No history yet.';
    await interaction.reply({ content: `**${title}**\n${body}`.slice(0, 1900), flags: MessageFlags.Ephemeral });
  }

  // Buttons, forms and /gan pending.
  client.on('interactionCreate', async interaction => {
    try {
      if (interaction.isButton() && interaction.customId.startsWith('gan:hist:')) {
        const [, , seq, kind] = interaction.customId.split(':');
        await showHistory(interaction, seq, kind);
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith('gan:')) {
        const [, action, id] = interaction.customId.split(':');
        if (action === 'accept' || action === 'reject') {
          const result = action === 'accept'
            ? await pipeline.onAccept(interaction.user.id, id)
            : await pipeline.onReject(interaction.user.id, id);
          await interaction.update({ components: [notice(RESULT_TEXT[result.status] || 'Done.')], flags: COMPONENTS_V2_FLAG });
          return;
        }
        await decisions.handle(interaction);
        return;
      }

      if (interaction.isModalSubmit() && interaction.customId.startsWith('gan:')) {
        await decisions.handleModal(interaction);
        return;
      }

      if (interaction.isChatInputCommand() && interaction.commandName === 'gan' && interaction.options.getSubcommand() === 'pending') {
        const held = acceptance.findHeld(interaction.user.id);
        if (!held) {
          await interaction.reply({ content: 'You have no message waiting for acceptance.', flags: MessageFlags.Ephemeral });
          return;
        }
        await interaction.reply({
          content: `Your message is waiting for you to accept it:\n> ${held.text.slice(0, 1500)}`,
          components: [{
            type: 1,
            components: [
              { type: 2, style: 3, label: 'Accept', custom_id: `gan:accept:${held.messageId}` },
              { type: 2, style: 4, label: 'Reject', custom_id: `gan:reject:${held.messageId}` }
            ]
          }],
          flags: MessageFlags.Ephemeral
        });
      }
    } catch (error) {
      log.error('GAN interaction failed:', error.message);
    }
  });

  // /gan pending is registered once the bot is ready. It can take a few minutes to appear in Discord.
  const registerCommand = () => client.application?.commands.create({
    name: 'gan',
    description: 'GAN anonymous chat',
    options: [{ type: 1, name: 'pending', description: 'Show your message waiting for acceptance' }]
  }).catch(error => log.error('GAN could not register /gan:', error.message));
  if (client.isReady()) registerCommand();
  else client.once('ready', registerCommand);

  // Refresh of old admin posts: only when the queue has been quiet for a minute and nothing is queued.
  const refreshTimer = setInterval(async () => {
    try {
      if (!channels.admin || queue.pending() > 0 || Date.now() - lastJobAt < IDLE_MS) return;
      const seqs = profiles.takeDirtySeqs(store.readAll('events').records).slice(0, REFRESH_BATCH);
      for (const seq of seqs) {
        await queue.enqueue({ channelId: channels.admin, action: 'admin-refresh', payload: { seq } });
      }
    } catch (error) {
      log.error('GAN refresh failed:', error.message);
    }
  }, REFRESH_CHECK_MS);
  refreshTimer.unref?.();

  // Invite check once an hour: a removed invite is replaced, and the old admin posts are refreshed.
  const inviteTimer = setInterval(async () => {
    for (const [guildId, channelId] of Object.entries(servers.getServers())) {
      try {
        if (await invites.check(guildId, channelId)) profiles.markGuild(guildId);
      } catch (error) {
        log.error(`GAN invite check failed for server ${guildId}: ${error.message}`);
      }
    }
  }, INVITE_CHECK_MS);
  inviteTimer.unref?.();

  // Disk check once an hour. Warns the report channel once a day while the drive is at or above 70%.
  let warnedOn = null;
  const diskTimer = setInterval(async () => {
    try {
      const disk = checkDisk(dataDir);
      const today = new Date().toISOString().slice(0, 10);
      if (disk.warn && warnedOn !== today) {
        warnedOn = today;
        await adapter.postFollowup(channels.report, `Disk warning: the drive is ${disk.usedPercent}% full (warning level ${disk.warnAt}%). GAN keeps its records forever, so plan storage before it fills.`);
      }
    } catch (error) {
      log.error('GAN disk check failed:', error.message);
    }
  }, DISK_CHECK_MS);
  diskTimer.unref?.();

  log.log(`GAN is running. Pictures: ${pictures ? 'on' : 'off'}. Invites: ${invites ? 'on' : 'off'}. Avatar log: ${channels.avatar ? 'on' : 'off'}.`);
  return instance;
}

module.exports = { startGan, getGan };
