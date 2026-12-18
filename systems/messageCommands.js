const {
  EmbedBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const config = require('../config');
const EMOJIS = require('../utils/emojis');
const T = require('./activityTracker');

const V2 = MessageFlags.IsComponentsV2;
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const send = (message, text, color) =>
  message.reply({ components: [panel(text, color)], flags: V2, allowedMentions: { parse: [] } });

const fail = (message, reason) => send(message, `${EMOJIS.cross} | ${reason}`, 0xED4245);

const usage = (message, title, lines) =>
  send(message, `- ${EMOJIS.crown} **${title} Usage**\n` + lines.map(l => `> ${l}`).join('\n'));

const isAdmin = message => message.member.permissions.has(PermissionsBitField.Flags.ManageGuild);

const userIdFrom = (message, token) =>
  message.mentions.users.first()?.id ||
  /^<@!?(\d+)>$/.exec(token || '')?.[1] ||
  (/^\d{15,20}$/.test(token || '') ? token : null);

const roleIdFrom = (message, token) =>
  message.mentions.roles.first()?.id ||
  /^<@&(\d+)>$/.exec(token || '')?.[1] ||
  (/^\d{15,20}$/.test(token || '') ? token : null);

const channelIdFrom = (message, token) =>
  message.mentions.channels.first()?.id ||
  /^<#(\d+)>$/.exec(token || '')?.[1] ||
  (/^\d{15,20}$/.test(token || '') ? token : null);

// Log line for every admin change (item 9)
function logChange(message, action, detail) {
  return send(
    message,
    `- ${EMOJIS.tick} **${action}**\n` +
    `> ${detail}\n` +
    `> By: ${message.author}\n` +
    `> <t:${Math.floor(Date.now() / 1000)}:F>`
  );
}

// ---------- Counting (called for every guild message) ----------
async function handleMessageCount(message) {
  const result = T.recordMessage(
    message.guild.id,
    message.channel.id,
    message.author.id,
    message.channel.parentId || null
  );

  if (result.counted && result.rewards.length && message.member) {
    for (const roleId of result.rewards) {
      await message.member.roles.add(roleId).catch(() => {});
    }
  }
}

// ---------- Commands ----------
async function messages(message, args) {
  if (!message.guild) return fail(message, 'This command can only be used inside a server.');

  const token = (args[0] || '').toLowerCase();

  // !messages channels — leaderboard of the most active channels
  if (token === 'channels') {
    const top = T.getTopChannels(message.guild.id, 10)
      .filter(item => message.guild.channels.cache.has(item.channelId));

    if (!top.length) {
      return send(message, '- ' + EMOJIS.crown + ' **Most Active Channels**\n> No message activity has been recorded yet.');
    }

    const lines = top.map((item, index) => {
      const channel = message.guild.channels.cache.get(item.channelId);
      const medal = ['🥇', '🥈', '🥉'][index] || '**' + (index + 1) + '.**';
      return medal + ' ' + channel + ' — **' + item.count.toLocaleString() + '** messages';
    });

    const container = panel(
      '- ' + EMOJIS.crown + ' **Most Active Channels**\n' +
      '> Top ' + top.length + ' channels by recorded lifetime messages\n\n' +
      lines.join('\n') +
      '\n\n-# Counts include messages recorded by Aevum since tracking began.'
    );
    return message.reply({
      components: [container],
      flags: V2,
      allowedMentions: { parse: [] },
    });
  }

  // !messages #channel — lifetime count for one channel
  const channelId = channelIdFrom(message, args[0]);
  if (channelId) {
    const channel = message.guild.channels.cache.get(channelId);
    if (!channel) return fail(message, 'That channel is not in this server.');

    const channelType = channel.type;
    const supportedTypes = [
      ChannelType.GuildText,
      ChannelType.GuildAnnouncement,
      ChannelType.GuildVoice,
      ChannelType.GuildStageVoice,
      ChannelType.GuildForum,
      ChannelType.GuildMedia,
    ];
    if (!supportedTypes.includes(channelType)) {
      return fail(message, 'Choose a server channel that can contain messages.');
    }

    const count = T.getChannelMessageCount(message.guild.id, channelId);
    const top = T.getTopChannels(message.guild.id, 1000);
    const rank = top.findIndex(item => item.channelId === channelId) + 1;
    const category = channel.parent;

    const text =
      '- ' + EMOJIS.crown + ' **Channel Message Statistics**\n' +
      '> Channel: ' + channel + '\n' +
      '> Category: ' + (category ? category.name : 'No category') + '\n\n' +
      '**Recorded messages**\n> ' + count.toLocaleString() + ' lifetime messages\n\n' +
      '**Activity rank**\n> ' + (rank ? '#' + rank + ' of ' + top.length + ' tracked channels' : 'Not ranked yet') + '\n\n' +
      '-# Counts cover messages recorded by Aevum since tracking began; older messages are not backfilled.';

    return message.reply({
      components: [panel(text, config.embedColor)],
      flags: V2,
      allowedMentions: { parse: [] },
    });
  }

  // !messages [@user] — user statistics (defaults to the command author)
  const user = message.mentions.users.first() || message.author;
  const member = await message.guild.members.fetch(user.id).catch(() => null);
  const c = T.getCounts(message.guild.id, user.id);

  const text =
    '- ' + EMOJIS.crown + ' **' + (member?.displayName || user.username) + '\'s Message Statistics**\n' +
    '> Server: **' + message.guild.name + '**\n\n' +
    '**All time** • **' + c.all.toLocaleString() + '** messages\n' +
    '**This year** • **' + c.yearly.toLocaleString() + '** messages\n' +
    '**This month** • **' + c.monthly.toLocaleString() + '** messages\n' +
    '**This week** • **' + c.weekly.toLocaleString() + '** messages\n' +
    '**Today** • **' + c.daily.toLocaleString() + '** messages\n\n' +
    '-# Statistics are based on messages Aevum has recorded.';

  return message.reply({
    components: [panel(text, member?.displayColor || config.embedColor)],
    flags: V2,
    allowedMentions: { parse: [] },
  });
}
async function adjust(message, args, sign) {
  const name = sign > 0 ? 'addmessages' : 'removemessages';
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');
  const id = userIdFrom(message, args[0]);
  const n = parseInt(args[1], 10);
  if (!id || !(n > 0)) {
    return usage(message, name, [`\`!${name} @user <number>\``]);
  }
  const total = T.adjustMessages(message.guild.id, id, sign * n);
  return logChange(
    message,
    sign > 0 ? 'Messages added' : 'Messages removed',
    `<@${id}> ${sign > 0 ? '+' : '-'}${n} • All time now: **${total}**`
  );
}

async function addmessages(message, args) {
  return adjust(message, args, 1);
}

async function removemessages(message, args) {
  return adjust(message, args, -1);
}

async function clearmsgs(message, args) {
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');

  const id = userIdFrom(message, args[0]);
  if (id) {
    const removed = T.clearMessages(message.guild.id, id);
    if (!removed) return fail(message, `<@${id}> has no message data to clear.`);
    return logChange(message, 'Messages cleared', `All counts reset for <@${id}>`);
  }

  // Everyone: ask for confirmation first
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('msgs_clear_yes').setLabel('Yes, clear everyone').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('msgs_clear_no').setLabel('Cancel').setStyle(ButtonStyle.Secondary)
  );
  const container = panel(
    `- **Clear message counts for everyone?**\n> This resets all counts in this server and cannot be undone.`,
    0xFEE75C
  ).addActionRowComponents(row);

  const prompt = await message.reply({ components: [container], flags: V2, allowedMentions: { parse: [] } });
  const collector = prompt.createMessageComponentCollector({ time: 30000, max: 1 });

  collector.on('collect', async i => {
    if (i.user.id !== message.author.id) {
      await i.reply({ content: `${EMOJIS.cross} | Only the person who ran this can confirm.`, ephemeral: true });
      return;
    }
    if (i.customId === 'msgs_clear_yes') {
      const count = T.clearMessages(message.guild.id, null);
      await i.update({ components: [panel(`${EMOJIS.tick} | Cleared counts for **${count}** user(s).`, 0x57F287)], flags: V2 });
    } else {
      await i.update({ components: [panel(`${EMOJIS.cross} | Clear cancelled.`, 0xED4245)], flags: V2 });
    }
  });

  collector.on('end', async collected => {
    if (collected.size === 0) {
      await prompt.edit({ components: [panel(`${EMOJIS.clock} | Confirmation expired. Nothing was cleared.`, 0xFEE75C)], flags: V2 }).catch(() => {});
    }
  });
}

async function setmessagerole(message, args) {
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');
  const count = parseInt(args[0], 10);
  const roleId = roleIdFrom(message, args[1]);
  if (!(count > 0) || !roleId) {
    return usage(message, 'setmessagerole', ['`!setmessagerole <count> @role`']);
  }
  if (!message.guild.roles.cache.has(roleId)) return fail(message, 'That role is not in this server.');

  const s = T.getSettings(message.guild.id);
  const rewards = s.roleRewards.filter(r => r.count !== count).concat({ count, roleId })
    .sort((a, b) => a.count - b.count);
  T.updateSettings(message.guild.id, { roleRewards: rewards });
  return logChange(message, 'Message role set', `<@&${roleId}> at **${count}** messages`);
}

async function unsetmessagerole(message, args) {
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');
  const count = parseInt(args[0], 10);
  if (!(count > 0)) return usage(message, 'unsetmessagerole', ['`!unsetmessagerole <count>`']);

  const s = T.getSettings(message.guild.id);
  const rewards = s.roleRewards.filter(r => r.count !== count);
  if (rewards.length === s.roleRewards.length) return fail(message, `No message role is set at **${count}**.`);
  T.updateSettings(message.guild.id, { roleRewards: rewards });
  return logChange(message, 'Message role removed', `Rule at **${count}** messages deleted`);
}

async function viewmessageroles(message) {
  const s = T.getSettings(message.guild.id);
  if (!s.roleRewards.length) return send(message, `- ${EMOJIS.crown} **Message Roles**\n> No message roles are set.`);
  const lines = s.roleRewards.map(r => `> **${r.count}** messages → <@&${r.roleId}>`).join('\n');
  return send(message, `- ${EMOJIS.crown} **Message Roles**\n${lines}`);
}

async function blacklistchannel(message, args) {
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');
  const id = channelIdFrom(message, args[0]);
  if (!id) return usage(message, 'blacklistchannel', ['`!blacklistchannel #channel`']);
  if (!message.guild.channels.cache.has(id)) return fail(message, 'That channel is not in this server.');

  const s = T.getSettings(message.guild.id);
  if (s.blacklistChannels.includes(id)) return fail(message, `<#${id}> is already blacklisted.`);
  T.updateSettings(message.guild.id, { blacklistChannels: [...s.blacklistChannels, id] });
  return logChange(message, 'Channel blacklisted', `Messages in <#${id}> are no longer counted`);
}

async function unblacklistchannel(message, args) {
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');
  const id = channelIdFrom(message, args[0]);
  if (!id) return usage(message, 'unblacklistchannel', ['`!unblacklistchannel #channel`']);

  const s = T.getSettings(message.guild.id);
  if (!s.blacklistChannels.includes(id)) return fail(message, `<#${id}> is not blacklisted.`);
  T.updateSettings(message.guild.id, { blacklistChannels: s.blacklistChannels.filter(c => c !== id) });
  return logChange(message, 'Channel unblacklisted', `Messages in <#${id}> are counted again`);
}

async function blacklistedchannels(message) {
  const s = T.getSettings(message.guild.id);
  if (!s.blacklistChannels.length) return send(message, `- ${EMOJIS.crown} **Blacklisted Channels**\n> None.`);
  return send(message, `- ${EMOJIS.crown} **Blacklisted Channels**\n` + s.blacklistChannels.map(c => `> <#${c}>`).join('\n'));
}

// Categories can be given as a mention/ID or by name
function findCategory(message, token) {
  const id = channelIdFrom(message, token);
  const cache = message.guild.channels.cache;
  const byId = id && cache.get(id);
  if (byId && byId.type === ChannelType.GuildCategory) return byId;
  const name = (token || '').toLowerCase();
  return cache.find(c => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === name) || null;
}

async function blacklistcategory(message, args) {
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');
  const token = args.join(' ');
  if (!token) return usage(message, 'blacklistcategory', ['`!blacklistcategory <category name or ID>`']);
  const category = findCategory(message, token);
  if (!category) return fail(message, 'No category matches that name or ID.');

  const s = T.getSettings(message.guild.id);
  if (s.blacklistCategories.includes(category.id)) return fail(message, `**${category.name}** is already blacklisted.`);
  T.updateSettings(message.guild.id, { blacklistCategories: [...s.blacklistCategories, category.id] });
  return logChange(message, 'Category blacklisted', `Messages in **${category.name}** are no longer counted`);
}

async function unblacklistcategory(message, args) {
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');
  const token = args.join(' ');
  if (!token) return usage(message, 'unblacklistcategory', ['`!unblacklistcategory <category name or ID>`']);
  const category = findCategory(message, token);
  const s = T.getSettings(message.guild.id);
  const id = category ? category.id : token;
  if (!s.blacklistCategories.includes(id)) return fail(message, 'That category is not blacklisted.');
  T.updateSettings(message.guild.id, { blacklistCategories: s.blacklistCategories.filter(c => c !== id) });
  return logChange(message, 'Category unblacklisted', `Messages in **${category?.name || id}** are counted again`);
}

async function blacklistedcategories(message) {
  const s = T.getSettings(message.guild.id);
  if (!s.blacklistCategories.length) return send(message, `- ${EMOJIS.crown} **Blacklisted Categories**\n> None.`);
  const lines = s.blacklistCategories.map(id => `> ${message.guild.channels.cache.get(id)?.name || id}`).join('\n');
  return send(message, `- ${EMOJIS.crown} **Blacklisted Categories**\n${lines}`);
}

async function setresettime(message, args) {
  if (!isAdmin(message)) return fail(message, 'You need the **Manage Server** permission.');
  const kind = (args[0] || '').toLowerCase();
  const time = args[1];
  if (!['daily', 'weekly'].includes(kind) || !TIME_RE.test(time || '')) {
    return usage(message, 'setresettime', [
      '`!setresettime daily <HH:MM>` - day, month and year boundary (UTC)',
      '`!setresettime weekly <HH:MM>` - week boundary, weeks start Monday (UTC)',
    ]);
  }
  const patch = kind === 'daily' ? { dailyReset: time } : { weeklyReset: time };
  T.updateSettings(message.guild.id, patch);
  return logChange(message, 'Reset time set', `**${kind}** resets at **${time} UTC**`);
}

module.exports = {
  handleMessageCount,
  handlers: {
    messages,
    addmessages,
    removemessages,
    clearmsgs,
    setmessagerole,
    unsetmessagerole,
    viewmessageroles,
    blacklistchannel,
    unblacklistchannel,
    blacklistedchannels,
    blacklistcategory,
    unblacklistcategory,
    blacklistedcategories,
    setresettime,
  },
};
