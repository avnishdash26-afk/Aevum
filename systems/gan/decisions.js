'use strict';
// Moderation buttons and forms. Every decision is checked against who is acting, recorded, and sent to the audit log.
// A decision is final once one authorised person makes it.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { parseDuration, DEFAULT } = require('../../utils/gan/duration');
const { notice, COMPONENTS_V2_FLAG } = require('../../utils/gan/containers');
const { PRESETS } = require('./helpers');
const { dmFor } = require('./dm-text');

const LABEL = { warn: 'Warned', mute: 'Muted', tempban: 'Temp banned', permban: 'Perm banned', dismiss: 'Dismissed' };
const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral });

function createDecisions({ reports, moderation, helpers, adapter, audit, ownerId, log = console }) {
  async function punish({ report, kind, durationMs = null, actorId }) {
    const p = await moderation.apply({ discordId: report.reportedDiscordId, kind, durationMs, reportId: report.id, by: actorId });
    const until = p.permanent ? 'permanently' : p.expiresAt ? `until ${new Date(p.expiresAt).toISOString()} (UTC)` : 'no end';
    await reports.decide(report.id, `${LABEL[kind]} by ${actorId}, ${p.id}, ${until}`, actorId);
    await audit.record({ actor: actorId, action: kind, reportId: report.id, punishmentId: p.id, discordId: report.reportedDiscordId, durationMs });
    await adapter.dm(report.reportedDiscordId, dmFor(kind, p)).catch(() => {});
    return `${LABEL[kind]}. Punishment ${p.id}.`;
  }

  async function dismiss({ report, actorId }) {
    await reports.decide(report.id, `Dismissed by ${actorId}`, actorId);
    await audit.record({ actor: actorId, action: 'dismiss', reportId: report.id });
    return 'Dismissed. No punishment was given.';
  }

  const durationForm = (reportId, action) => new ModalBuilder()
    .setCustomId(`gan:durform:${reportId}:${action}`)
    .setTitle(`${action === 'mute' ? 'Mute' : 'Temp ban'} duration`)
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('duration').setLabel(`Duration, e.g. 1h, 1d, 1w, 1mo, 1y (blank = ${DEFAULT})`)
        .setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(6)
    ));

  // Buttons: gan:report:<reportId>:<action>, gan:confirm:<reportId>:permban, gan:appeal:<appealId>:<approve|deny>, gan:mod:<userId>:<preset>
  async function handle(interaction) {
    const [, kind, id, action] = interaction.customId.split(':');
    const actorId = interaction.user.id;

    if (kind === 'report') {
      const report = reports.get(id);
      if (!report) return interaction.reply(ephemeral('That report was not found.'));
      if (report.decision) return interaction.reply(ephemeral(`This report was already decided: ${report.decision}`));
      const check = helpers.canDecide(actorId, action);
      if (!check.ok) return interaction.reply(ephemeral(check.reason));
      if (action === 'mute' || action === 'tempban') return interaction.showModal(durationForm(id, action));
      if (action === 'permban') {
        return interaction.reply({
          content: `Confirm a permanent ban for ${report.reportedAnon}? This ends only when an approved appeal lifts it.`,
          components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`gan:confirm:${id}:permban`).setLabel('Confirm perm ban').setStyle(ButtonStyle.Danger)
          )],
          flags: MessageFlags.Ephemeral
        });
      }
      const text = action === 'dismiss' ? await dismiss({ report, actorId }) : await punish({ report, kind: action, actorId });
      return interaction.reply(ephemeral(text));
    }

    if (kind === 'confirm') {
      const report = reports.get(id);
      if (!report || report.decision) return interaction.update({ content: 'This report is already decided.', components: [] });
      const check = helpers.canDecide(actorId, 'permban');
      if (!check.ok) return interaction.update({ content: check.reason, components: [] });
      const text = await punish({ report, kind: 'permban', actorId });
      return interaction.update({ content: text, components: [] });
    }

    if (kind === 'appeal') {
      const decision = action === 'approve' ? 'approve' : 'deny';
      const appeal = moderation.appealsFor(id);
      if (!appeal || appeal.status !== 'open') return interaction.reply(ephemeral('This appeal is not open.'));
      const check = helpers.canDecide(actorId, appeal.kind);
      if (!check.ok) return interaction.reply(ephemeral(check.reason));
      await moderation.decideAppeal(id, decision, actorId);
      await audit.record({ actor: actorId, action: `appeal-${decision}`, appealId: id, punishmentId: appeal.punishmentId });
      await adapter.dm(appeal.discordId, decision === 'approve' ? `Your appeal ${id} was approved. The punishment is lifted.` : `Your appeal ${id} was denied.`).catch(() => {});
      return interaction.update({ components: [notice(`Appeal ${id}: ${decision === 'approve' ? 'approved' : 'denied'} by you.`)], flags: COMPONENTS_V2_FLAG });
    }

    if (kind === 'mod') {
      if (actorId !== ownerId) return interaction.reply(ephemeral('Only the owner can change helpers.'));
      if (action === 'custom') {
        return interaction.showModal(new ModalBuilder().setCustomId(`gan:modform:${id}`).setTitle('Custom helper role')
          .addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('powers').setLabel('Powers: warn, mute, tempban, dismiss').setStyle(TextInputStyle.Short).setRequired(true)),
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('mute').setLabel('Mute limit, e.g. 7d or 1mo (blank = none)').setStyle(TextInputStyle.Short).setRequired(false)),
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('tempban').setLabel('Temp ban limit, e.g. 30d (blank = none)').setStyle(TextInputStyle.Short).setRequired(false))
          ));
      }
      if (!PRESETS[action]) return interaction.reply(ephemeral('Unknown role.'));
      await helpers.set(id, { preset: action }, actorId);
      await audit.record({ actor: actorId, action: 'helper-set', helperId: id, preset: action });
      return interaction.update({ content: `Helper set to ${action}.`, components: [] });
    }

    return interaction.reply(ephemeral('Unknown action.'));
  }

  // Forms: gan:durform:<reportId>:<action> and gan:modform:<userId>
  async function handleModal(interaction) {
    const [, kind, id, action] = interaction.customId.split(':');
    const actorId = interaction.user.id;

    if (kind === 'durform') {
      const text = interaction.fields.getTextInputValue('duration').trim();
      const durationMs = parseDuration(text || DEFAULT);
      if (!durationMs) return interaction.reply(ephemeral('That duration is not valid. Use s, m, h, d, w, mo or y, for example 1h or 1mo.'));
      const report = reports.get(id);
      if (!report || report.decision) return interaction.reply(ephemeral('This report is already decided.'));
      const check = helpers.canDecide(actorId, action, durationMs);
      if (!check.ok) return interaction.reply(ephemeral(check.reason));
      const result = await punish({ report, kind: action, durationMs, actorId });
      return interaction.reply(ephemeral(result));
    }

    if (kind === 'modform') {
      if (actorId !== ownerId) return interaction.reply(ephemeral('Only the owner can change helpers.'));
      const powers = interaction.fields.getTextInputValue('powers').split(',').map(p => p.trim().toLowerCase()).filter(Boolean);
      const muteCap = interaction.fields.getTextInputValue('mute').trim();
      const tempCap = interaction.fields.getTextInputValue('tempban').trim();
      const caps = {};
      if (muteCap) caps.mute = parseDuration(muteCap);
      if (tempCap) caps.tempban = parseDuration(tempCap);
      if ((muteCap && !caps.mute) || (tempCap && !caps.tempban)) return interaction.reply(ephemeral('A limit is not valid. Use a number and a unit, for example 7d or 1mo.'));
      try {
        await helpers.set(id, { powers, caps }, actorId);
      } catch (error) {
        return interaction.reply(ephemeral(error.message));
      }
      await audit.record({ actor: actorId, action: 'helper-set', helperId: id, preset: 'custom', powers });
      return interaction.reply(ephemeral('Custom helper role saved.'));
    }

    return interaction.reply(ephemeral('Unknown form.'));
  }

  return { handle, handleModal };
}

module.exports = { createDecisions, dmFor };
