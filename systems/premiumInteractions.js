'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  ModalBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');
const config = require('../config');
const store = require('./premiumStore');
const premium = require('./premiumManager');

const V2 = MessageFlags.IsComponentsV2;
const CROSS = '<:cross:1561217960436179055>';

function panel(text, color = config.embedColor) {
  return new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
}

function disableComponents() {
  return [panel('## Request expired\nThis interaction is no longer active.')];
}

async function replyPrivate(interaction, content) {
  const payload = { components: [panel(content)], flags: V2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload).catch(() => {});
  return interaction.reply(payload).catch(() => {});
}

async function openRedeemModal(interaction, requestId) {
  const state = await store.load();
  const session = state.activationSessions[requestId];
  if (!session || session.sfId !== interaction.user.id || session.stage !== 'awaiting-code' || session.expiresAt <= Date.now()) {
    await replyPrivate(interaction, 'This activation session has expired. Run the activation command again.');
    return;
  }
  const modal = new ModalBuilder()
    .setCustomId(`premium:redeem-submit:${requestId}`)
    .setTitle('Enter Special Friend Code')
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('redeem-code')
        .setLabel('Six-character redeem code')
        .setStyle(TextInputStyle.Short)
        .setMinLength(6)
        .setMaxLength(6)
        .setRequired(true)
        .setPlaceholder('Enter your private code')
    ));
  await interaction.showModal(modal);
}

async function submitRedeemModal(interaction, requestId, client) {
  const code = interaction.fields.getTextInputValue('redeem-code');
  const result = await premium.checkRedeemCode(requestId, interaction.user.id, code, client);
  if (!result.ok) {
    const text = result.reason === 'locked'
      ? 'Redeem is temporarily unavailable. Please try again later.'
      : result.reason === 'expired'
        ? 'This activation session expired. Run the activation command again.'
        : 'The code could not be accepted. Check it and try again if you are not locked out.';
    await replyPrivate(interaction, text);
    return;
  }

  const state = await store.load();
  const session = state.activationSessions[requestId];
  if (!session) {
    await replyPrivate(interaction, 'This activation session is no longer available.');
    return;
  }
  const guild = client.guilds.cache.get(session.guildId);
  if (!guild) {
    await premium.rejectActivationSession(requestId, interaction.user.id);
    await replyPrivate(interaction, 'The bot is no longer in that server. Start a new request if it rejoins.');
    return;
  }
  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) {
    await premium.rejectActivationSession(requestId, interaction.user.id);
    await replyPrivate(interaction, 'You must still be a member of the target server to activate Premium.');
    return;
  }

  const ownerApprovalRequired = guild.ownerId !== interaction.user.id;
  const durationLabel = session.duration.permanent ? 'Permanent' : session.duration.label;
  const confirmId = `premium:sf-confirm:${requestId}`;
  const confirmMessage = await interaction.user.send({
    components: [new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `## Premium activation confirmation\n` +
        `**Server:** ${guild.name} (${guild.id})\n` +
        `**Requested duration:** ${durationLabel}\n` +
        `**Requester:** ${member.user.tag || member.user.username} (${member.id})\n` +
        `**Server-owner approval:** ${ownerApprovalRequired ? 'Required' : 'Not required'}\n\n` +
        'Confirm only if you intended to request this activation. This confirmation expires in 2 minutes.'
      ))
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${confirmId}:yes`).setLabel('Confirm').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`${confirmId}:no`).setLabel('Reject').setStyle(ButtonStyle.Danger)
      ))],
    flags: V2,
    allowedMentions: { parse: [] }
  }).catch(() => null);

  if (!confirmMessage) {
    await premium.rejectActivationSession(requestId, interaction.user.id);
    await replyPrivate(interaction, 'I could not DM you the confirmation. No Premium was activated; please enable DMs and try again.');
    return;
  }

  await store.update(draft => {
    const current = draft.activationSessions[requestId];
    if (current && current.sfId === interaction.user.id) {
      current.confirmMessageId = confirmMessage.id;
      current.confirmChannelId = confirmMessage.channelId;
      current.confirmExpiresAt = Date.now() + 120_000;
    }
  });
  await replyPrivate(interaction, 'Your code was accepted. Check your DMs to confirm the activation request.');

  setTimeout(async () => {
    try {
      const fresh = await confirmMessage.channel.messages.fetch(confirmMessage.id);
      if (JSON.stringify(fresh.components).includes(confirmId)) {
        await fresh.edit({ components: [panel('## Confirmation expired\nNo Premium was activated.')], flags: V2, allowedMentions: { parse: [] } });
      }
    } catch {}
  }, 120_000).unref?.();
}

async function handleSfConfirmation(interaction, requestId, decision, client) {
  const before = await store.load();
  const pendingSession = before.activationSessions[requestId];
  if (!pendingSession || pendingSession.sfId !== interaction.user.id || pendingSession.confirmMessageId !== interaction.message.id || pendingSession.confirmExpiresAt <= Date.now()) {
    await replyPrivate(interaction, 'This confirmation is no longer valid.');
    await interaction.message.edit({ components: disableComponents(interaction.message), flags: V2 }).catch(() => {});
    return;
  }
  const result = decision === 'yes'
    ? await premium.confirmActivation(requestId, interaction.user.id, client)
    : (await premium.rejectActivationSession(requestId, interaction.user.id), { ok: true, rejected: true });

  if (!result.ok) {
    await replyPrivate(interaction, result.reason === 'expired'
      ? 'This confirmation has expired. Run the activation command again.'
      : 'This request could not be completed. No Premium was activated.');
    await interaction.message.edit({ components: disableComponents(interaction.message), flags: V2 }).catch(() => {});
    return;
  }

  await interaction.message.edit({
    components: [panel(decision === 'no'
      ? '## Request rejected\nNo Premium was activated.'
      : result.approvalPending
        ? `## Sent for owner approval\nYour request for **${result.guildName}** has been sent to the bot owner. You will receive a DM when it is decided.`
        : `## Premium activated\nPremium is now active for **${result.guildName}**.`, config.embedColor)],
    flags: V2,
    allowedMentions: { parse: [] }
  }).catch(() => {});
  await replyPrivate(interaction, decision === 'no' ? 'Request rejected.' : result.approvalPending ? 'Request sent for owner approval.' : 'Premium activated.');
}

async function handleReset(interaction, requestId, decision) {
  const before = await store.load();
  const pendingReset = before.resetRequests[requestId];
  if (!pendingReset || pendingReset.userId !== interaction.user.id || pendingReset.messageId !== interaction.message.id) {
    await replyPrivate(interaction, 'This reset request is no longer valid.');
    await interaction.message.edit({ components: disableComponents(interaction.message), flags: V2 }).catch(() => {});
    return;
  }
  const result = await premium.finishReset(requestId, interaction.user.id, decision === 'yes');
  if (!result.ok) {
    await replyPrivate(interaction, 'This reset request has expired or is no longer valid.');
    await interaction.message.edit({ components: disableComponents(interaction.message), flags: V2 }).catch(() => {});
    return;
  }
  await interaction.message.edit({
    components: [panel(result.rejected ? '## Redeem-code reset cancelled\nYour current code has not changed.' : '## Redeem-code reset confirmed\nYour redeem code has been rotated and sent to you privately.')],
    flags: V2,
    allowedMentions: { parse: [] }
  }).catch(() => {});
  if (result.code) {
    await interaction.user.send({ content: `Your new Special Friend redeem code is: **${result.code}**`, allowedMentions: { parse: [] } }).catch(() => {});
  }
  await replyPrivate(interaction, result.rejected ? 'Your current code was kept.' : 'Your new code was sent to your DMs.');
}

async function handleInteraction(interaction, client) {
  if (interaction.isButton()) {
    const id = interaction.customId;
    let match = id.match(/^premium:redeem-open:([\w-]+)$/);
    if (match) return openRedeemModal(interaction, match[1]);

    match = id.match(/^premium:sf-confirm:([\w-]+):(yes|no)$/);
    if (match) return handleSfConfirmation(interaction, match[1], match[2], client);

    match = id.match(/^premium:reset:([\w-]+):(yes|no)$/);
    if (match) return handleReset(interaction, match[1], match[2]);
    return;
  }

  if (interaction.isModalSubmit()) {
    const match = interaction.customId.match(/^premium:redeem-submit:([\w-]+)$/);
    if (match) return submitRedeemModal(interaction, match[1], client);
  }
}

module.exports = { handleInteraction, panel, V2, sendError: premium.sendError };
