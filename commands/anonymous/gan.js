'use strict';
// !GAN command: setup, leave, profile, report, appeal, mod, history, block, unblock, stats, rules, help.
const { PermissionFlagsBits } = require('discord.js');
const config = require('../../config');
const { getGan } = require('../../systems/gan');
const { RULES_TEXT } = require('../../systems/gan/texts');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { appealContainer, row } = require('../../utils/gan/containers');
const { recentFor, withSearchAnimation, historyText } = require('../../systems/gan/history');

const NO_MENTIONS = { parse: [] };
const NEEDED_IN_CHANNEL = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.ManageMessages
];

const reply = (message, content) => message.reply({ content, allowedMentions: NO_MENTIONS });

function helpText() {
  const p = config.prefix;
  return [
    `**GAN commands**`,
    `\`${p}GAN setup #channel\`: set this server's GAN channel (Manage Server)`,
    `\`${p}GAN leave\`: remove this server's GAN channel (Manage Server)`,
    `\`${p}GAN profile\`: show your anonymous ID and status`,
    `\`${p}GAN history\`: show your last GAN messages`,
    `\`${p}GAN stats\`: show the size of the GAN network`,
    `\`${p}GAN block <anonymous ID>\`: stop replies between you and that person (private)`,
    `\`${p}GAN unblock <anonymous ID>\`: undo a block (private)`,
    `\`${p}GAN rules\`: show the GAN rules`,
    `\`${p}GAN report <reason>\`: report a message (reply to it), or \`${p}GAN report <message ID> <reason>\``,
    `\`/gan pending\`: show a first message waiting for your acceptance`
  ].join('\n');
}

module.exports = {
  name: 'gan',
  aliases: [],
  category: 'GAN',
  description: 'Anonymous chat shared between servers. Use the subcommands to set up, report and manage it.',
  usage: '<setup|leave|profile|rules|history|report|appeal|block|unblock|stats|mod|help>',
  async execute(message, args) {
    const gan = getGan();
    if (!gan) return reply(message, 'GAN is not running. The owner must set the GAN channels in .env.');
    const sub = (args[0] || 'help').toLowerCase();

    if (sub === 'setup') {
      if (!message.guild || !message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return reply(message, 'You need the Manage Server permission to set up GAN.');
      }
      const target = message.mentions.channels.first();
      if (!target || !target.isTextBased()) return reply(message, `Mention the channel, for example \`${config.prefix}GAN setup #gan\`.`);
      const me = message.guild.members.me;
      if (!target.permissionsFor(me)?.has(NEEDED_IN_CHANNEL)) {
        return reply(message, 'I need View Channel, Send Messages, Embed Links and Manage Messages in that channel.');
      }
      await gan.servers.setServerChannel(message.guild.id, target.id);
      await gan.audit.record({ actor: message.author.id, action: 'gan-setup', guildId: message.guild.id, channelId: target.id });
      return reply(message, `GAN is now set up in ${target}.`);
    }

    if (sub === 'leave') {
      if (!message.guild || !message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return reply(message, 'You need the Manage Server permission to remove GAN.');
      }
      if (!gan.servers.getChannel(message.guild.id)) return reply(message, 'GAN is not set up in this server.');
      await gan.servers.removeServer(message.guild.id);
      await gan.audit.record({ actor: message.author.id, action: 'gan-leave', guildId: message.guild.id });
      return reply(message, 'GAN has been removed from this server. Past messages stay in the record for reports.');
    }

    if (sub === 'profile') {
      const anonId = gan.identities.anonFor(message.author.id);
      if (!anonId) return reply(message, 'You have not used GAN yet. Your ID is created with your first message.');
      const accepted = gan.acceptance.hasAccepted(message.author.id);
      const state = gan.moderation.statusOf(message.author.id);
      const punishments = state.active.length ? state.active.map(p => `${p.id}: ${p.kind}${p.expiresAt ? ` until ${new Date(p.expiresAt).toISOString()} (UTC)` : ''}`).join('\n') : 'none';
      return reply(message, `Your anonymous ID: **${anonId}**\nRules accepted: ${accepted ? 'yes' : 'not yet'}\nActive punishments: ${punishments}`);
    }

    if (sub === 'report') {
      const replied = message.reference?.messageId || null;
      const targetId = replied || args[1];
      const reason = (replied ? args.slice(1) : args.slice(2)).join(' ').trim();
      if (!targetId || !reason) {
        return reply(message, `Reply to the message and write \`${config.prefix}GAN report <reason>\`, or use \`${config.prefix}GAN report <message ID> <reason>\`.`);
      }
      const state = gan.moderation.statusOf(message.author.id);
      if (state.banned || state.muted) return reply(message, 'You cannot report while you are muted or banned.');
      const found = gan.resolveTarget(targetId);
      if (!found) return reply(message, 'That message is not a GAN message.');
      if (found.reportedDiscordId === message.author.id) return reply(message, 'You cannot report your own message.');
      const reporterAnon = gan.identities.anonFor(message.author.id);
      if (!reporterAnon) return reply(message, 'Send a GAN message first, so your anonymous ID is created.');
      const id = await gan.reports.file({
        reporterDiscordId: message.author.id, reporterAnon,
        seq: found.seq, text: found.text,
        inviteUrl: await gan.invites.forGuild(found.guildId, found.channelId),
        reportedDiscordId: found.reportedDiscordId, reportedAnon: found.reportedAnon,
        reason
      });
      await gan.adapter.dm(message.author.id, `Your report ${id} was received. Thank you.`).catch(() => {});
      return;
    }

    if (sub === 'appeal') {
      const punishmentId = args[1];
      const reason = args.slice(2).join(' ').trim();
      if (!punishmentId || !reason) return reply(message, `Use \`${config.prefix}GAN appeal <punishment ID> <reason>\`.`);
      const result = await gan.moderation.appeal({ discordId: message.author.id, punishmentId, reason });
      if (!result.ok) return reply(message, result.reason);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`gan:appeal:${result.appeal.id}:approve`).setLabel('Approve (lift)').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`gan:appeal:${result.appeal.id}:deny`).setLabel('Deny').setStyle(ButtonStyle.Danger)
      );
      await gan.adapter.postReport(gan.reportChannelId, appealContainer({
        id: result.appeal.id, punishmentId, kind: result.appeal.kind, discordId: message.author.id,
        reason, at: result.appeal.at,
        rows: [row([
          { style: 3, label: 'Approve (lift)', customId: `gan:appeal:${result.appeal.id}:approve` },
          { style: 4, label: 'Deny', customId: `gan:appeal:${result.appeal.id}:deny` }
        ])]
      }));
      await gan.adapter.dm(message.author.id, `Your appeal ${result.appeal.id} was received. You will be told the decision.`).catch(() => {});
      return;
    }

    if (sub === 'mod') {
      if (message.author.id !== config.ownerId) return reply(message, 'Only the owner can manage helpers.');
      const action = (args[1] || '').toLowerCase();
      const target = message.mentions.users.first();
      if (action === 'list') {
        const list = gan.helpers.list();
        return reply(message, list.length ? list.map(h => `${h.discordId}: ${h.preset} (${h.powers.join(', ') || 'no powers'})`).join('\n') : 'There are no helpers yet.');
      }
      if (!target) return reply(message, `Mention the person, for example \`${config.prefix}GAN mod add @name\`.`);
      if (action === 'remove') {
        const removed = await gan.helpers.remove(target.id, message.author.id);
        return reply(message, removed ? 'Helper removed.' : 'That person is not a helper.');
      }
      if (action === 'add') {
        const row = new ActionRowBuilder().addComponents(
          ...['viewer', 'moderator', 'senior', 'full', 'custom'].map(p => new ButtonBuilder().setCustomId(`gan:mod:${target.id}:${p}`).setLabel(p[0].toUpperCase() + p.slice(1)).setStyle(ButtonStyle.Primary))
        );
        return message.reply({ content: 'Choose the level of power for this helper. Only you can use these buttons.', components: [row], allowedMentions: NO_MENTIONS });
      }
      return reply(message, `Use \`${config.prefix}GAN mod add @name\`, \`remove @name\` or \`list\`.`);
    }

    if (sub === 'history') {
      const sent = await message.reply({ content: 'Searching', allowedMentions: NO_MENTIONS });
      const records = await withSearchAnimation(
        text => sent.edit({ content: text, allowedMentions: NO_MENTIONS }).catch(() => {}),
        async () => recentFor(gan.store, message.author.id)
      );
      return sent.edit({ content: historyText(records), allowedMentions: NO_MENTIONS }).catch(() => {});
    }

    if (sub === 'block' || sub === 'unblock') {
      const anonId = args[1];
      if (!anonId) return reply(message, `Use \`${config.prefix}GAN ${sub} <anonymous ID>\`.`);
      const target = gan.identities.discordFor(anonId);
      if (!target) return reply(message, 'No GAN user has that anonymous ID.');
      if (target === message.author.id) return reply(message, 'You cannot block yourself.');
      const changed = sub === 'block'
        ? await gan.blocks.block(message.author.id, target)
        : await gan.blocks.unblock(message.author.id, target);
      const text = sub === 'block'
        ? (changed ? 'Blocked. Replies between you and this person will not be shared.' : 'You had already blocked this person.')
        : (changed ? 'Unblocked.' : 'You had not blocked this person.');
      await gan.adapter.dm(message.author.id, text).catch(() => {});
      return;
    }

    if (sub === 'stats') {
      const servers = Object.keys(gan.servers.getServers()).length;
      const users = gan.identities.count();
      const sent = gan.store.readAll('events').records.filter(e => e.type === 'sent').length;
      const openReports = gan.reports.list().filter(r => !r.decision).length;
      return reply(message, `**GAN network**\nServers: ${servers}\nRegistered users: ${users}\nMessages sent: ${sent}\nOpen reports: ${openReports}`);
    }

    if (sub === 'rules') return reply(message, RULES_TEXT);

    return reply(message, helpText());
  }
};
