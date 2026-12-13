'use strict';
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, PermissionsBitField, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const nukeStore = require('../../utils/nukeStore');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };
const COOLDOWN_MS = 60 * 1000;
const CONFIRM_MS = 30 * 1000;
const MAX_PIN_TEXT = 2000;

const cooldowns = new Map();

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usageCard = () =>
  card(
    `- ${EMOJIS.dev} **Nuke**\n` +
    `> \`${config.prefix}nuke\` — recreate this channel, wiping every message\n` +
    `> \`${config.prefix}nuke keep\` — also copy the pinned messages into the new channel\n` +
    `> \`${config.prefix}nuke <#channel>\` — nuke a different channel\n` +
    `> \`${config.prefix}nuke protect <#channel>\`, \`unprotect\`, or \`protected\` — manage the protected list`
  );

// The channel from a mention or an ID
function resolveChannel(message, token) {
  const mentioned = message.mentions.channels.first();
  if (mentioned) return mentioned;
  const id = (token || '').replace(/[<#>]/g, '');
  if (/^\d{15,22}$/.test(id)) return message.guild.channels.cache.get(id) || null;
  return null;
}

// Re-posts each pinned message in the new channel through a webhook, so it keeps the author's name and avatar
async function copyPins(oldChannel, newChannel, reason) {
  const pinned = await oldChannel.messages.fetchPinned().catch(() => null);
  if (!pinned || pinned.size === 0) return { copied: 0, skipped: false };

  const webhook = await newChannel.createWebhook({ name: 'Pin copier', reason }).catch(() => null);
  if (!webhook) return { copied: 0, skipped: true };

  let copied = 0;
  const oldest = [...pinned.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  for (const msg of oldest) {
    const links = [...msg.attachments.values()].map(file => file.url);
    const content = [msg.content, ...links].filter(Boolean).join('\n').slice(0, MAX_PIN_TEXT);
    if (!content) continue;
    const sent = await webhook.send({
      content,
      username: msg.author.username.slice(0, 80),
      avatarURL: msg.author.displayAvatarURL(),
      allowedMentions: NO_MENTIONS
    }).catch(() => null);
    if (sent) {
      await sent.pin().catch(() => {});
      copied += 1;
    }
  }
  await webhook.delete(reason).catch(() => {});
  return { copied, skipped: false };
}

// Recreates the channel with the same settings, copies pins if asked, then deletes the old one
async function performNuke(message, channel, keep) {
  const reason = `Nuked by ${message.author.tag || message.author.username}`;
  const newChannel = await channel.clone({ reason });

  let pinNote = '';
  if (keep) {
    const result = await copyPins(channel, newChannel, reason);
    if (result.skipped) pinNote = 'Pinned messages could not be copied (the bot needs Manage Webhooks).';
    else pinNote = `Copied ${result.copied} pinned message(s).`;
  }

  await channel.delete(reason);
  await newChannel.send({
    components: [card(
      `- 💥 **Channel nuked**\n> By <@${message.author.id}>` +
      (pinNote ? `\n> ${pinNote}` : ''))],
    flags: V2,
    allowedMentions: NO_MENTIONS
  }).catch(() => {});
  return newChannel;
}

module.exports = {
  name: 'nuke',
  aliases: [],
  async execute(message, args, client) {
    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'Nuke only works in a server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const sub = (args[0] || '').toLowerCase();
    const who = `<@${message.author.id}>`;

    // Protected channel list (needs Manage Channels, like nuke itself)
    if (sub === 'protect' || sub === 'unprotect' || sub === 'protected') {
      if (!message.member.permissions.has(PermissionsBitField.Flags.ManageChannels)) {
        return message.reply({ components: [errorCard('Permission required', `${who} needs Manage Channels.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      if (sub === 'protected') {
        const ids = nukeStore.protectedList(message.guild.id);
        const lines = ids.length ? ids.map(id => `> <#${id}>`).join('\n') : '> None yet.';
        return message.reply({ components: [card(`- ${EMOJIS.dev} **Protected from nuke**\n${lines}`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      const target = resolveChannel(message, args[1]);
      if (!target) {
        return message.reply({ components: [errorCard('Channel not found', 'Mention a channel or use its ID.')], flags: V2, allowedMentions: NO_MENTIONS });
      }
      if (sub === 'protect') {
        const added = nukeStore.protect(message.guild.id, target.id);
        return message.reply({ components: [card(added ? `- ${EMOJIS.tick} **Protected**\n> <#${target.id}> can no longer be nuked.` : `- ${EMOJIS.dev} Already protected: <#${target.id}>`, 0x57F287)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      const removed = nukeStore.unprotect(message.guild.id, target.id);
      return message.reply({ components: [card(removed ? `- ${EMOJIS.tick} **Unprotected**\n> <#${target.id}> can be nuked again.` : `- ${EMOJIS.dev} Not on the list: <#${target.id}>`, 0x57F287)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    // Nuke itself
    const keep = args.some(arg => arg.toLowerCase() === 'keep');
    const channelToken = args.find(arg => arg.toLowerCase() !== 'keep');

    if (!message.member.permissions.has(PermissionsBitField.Flags.ManageChannels) || !message.member.permissions.has(PermissionsBitField.Flags.ManageMessages)) {
      return message.reply({ components: [errorCard('Permission required', `${who} needs Manage Channels and Manage Messages to nuke.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const channel = channelToken ? resolveChannel(message, channelToken) : message.channel;
    if (!channel || !channel.isTextBased()) {
      return message.reply({ components: [errorCard('Channel not found', 'Mention a text channel or use its ID.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    if (nukeStore.isProtected(message.guild.id, channel.id)) {
      return message.reply({ components: [errorCard('Protected channel', `<#${channel.id}> is on the protected list. Use \`${config.prefix}nuke unprotect\` first.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const me = message.guild.members.me;
    if (!channel.permissionsFor(me)?.has(PermissionsBitField.Flags.ManageChannels)) {
      return message.reply({ components: [errorCard('I am missing permissions', 'The bot needs Manage Channels in that channel.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (keep && !channel.permissionsFor(me)?.has([PermissionsBitField.Flags.ManageWebhooks, PermissionsBitField.Flags.ManageMessages])) {
      return message.reply({ components: [errorCard('I am missing permissions', 'Keeping pins needs Manage Webhooks and Manage Messages in that channel.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const wait = (cooldowns.get(message.guild.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      return message.reply({ components: [errorCard('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: NO_MENTIONS });
    }

    const confirm = new ButtonBuilder().setCustomId(`nuke_confirm:${message.id}`).setLabel('Confirm nuke').setStyle(ButtonStyle.Danger);
    const cancel = new ButtonBuilder().setCustomId(`nuke_cancel:${message.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary);
    const prompt = new ContainerBuilder()
      .setAccentColor(0xED4245)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `- 💥 **Nuke <#${channel.id}>?**\n` +
        `> This deletes every message in <#${channel.id}> and recreates it.\n` +
        `> Pinned messages: ${keep ? 'will be copied to the new channel' : 'will be lost'}\n` +
        `-# Only ${who} can confirm. Expires in 30 seconds.`))
      .addActionRowComponents(new ActionRowBuilder().addComponents(confirm, cancel));

    const sent = await message.reply({ components: [prompt], flags: V2, allowedMentions: NO_MENTIONS });

    const collector = sent.createMessageComponentCollector({
      filter: i => i.user.id === message.author.id && (i.customId === `nuke_confirm:${message.id}` || i.customId === `nuke_cancel:${message.id}`),
      time: CONFIRM_MS,
      max: 1
    });

    collector.on('collect', async interaction => {
      if (interaction.customId === `nuke_cancel:${message.id}`) {
        await interaction.update({ components: [card(`- ${EMOJIS.dev} **Cancelled**\n> Nothing was nuked.`)], flags: V2 }).catch(() => {});
        return;
      }

      cooldowns.set(message.guild.id, Date.now());
      await interaction.update({ components: [card(`- ${EMOJIS.clock} **Nuking…**`, 0xED4245)], flags: V2 }).catch(() => {});
      try {
        const newChannel = await performNuke(message, channel, keep);
        if (channel.id === message.channel.id) return;
        await message.channel.send({ components: [card(`- ${EMOJIS.tick} **Done**\n> New channel: <#${newChannel.id}>`, 0x57F287)], flags: V2, allowedMentions: NO_MENTIONS }).catch(() => {});
      } catch (error) {
        console.error('❌ Nuke failed:', error.message);
        await message.channel.send({ components: [errorCard('Nuke failed', 'Something went wrong. Check the bot permissions and try again.')], flags: V2, allowedMentions: NO_MENTIONS }).catch(() => {});
      }
    });

    collector.on('end', async collected => {
      if (collected.size > 0) return;
      await sent.edit({ components: [card(`- ${EMOJIS.dev} **Expired**\n> Nothing was nuked.`)], flags: V2 }).catch(() => {});
    });
  }
};
