'use strict';
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionsBitField,
  SeparatorBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

const V2 = MessageFlags.IsComponentsV2;
const PAGE_SIZE = 15;
const COLLECT_MS = 5 * 60 * 1000;
const MEMBER_CACHE_MS = 60 * 1000;
const SEP = ' • ';

// Button emojis (server emojis set for the bot)
const ICON = {
  prev: { id: '1562742927619526748', name: 'arrow2' },
  next: { id: '1562742937140461678', name: 'arrow3' },
  delete: { id: '1562742930907729944', name: 'delete' },
  jump: { id: '1562742940814549022', name: 'jump' }
};

// Subcommand catalogue (order matches the usage panel)
const TYPES = {
  activedeveloper: { label: 'Active developers', desc: 'Members with the Active Developer badge', icon: EMOJIS.dev },
  admins: { label: 'Admins', desc: 'Human members with the Administrator permission', icon: EMOJIS.staff },
  bans: { label: 'Bans', desc: 'Banned users in this server (needs Ban Members)', icon: EMOJIS.ban },
  boosters: { label: 'Boosters', desc: 'Members boosting this server, oldest boost first', icon: EMOJIS.heartFire },
  botemojis: { label: 'Bot emojis', desc: 'Every emoji the bot can see', icon: EMOJIS.sparkles },
  bots: { label: 'Bots', desc: 'Bot accounts in this server', icon: EMOJIS.bot },
  createpos: { label: 'Creation order', desc: 'Accounts ordered by when they were created', icon: EMOJIS.clock },
  early: { label: 'Early supporters', desc: 'Members with the Early Supporter badge', icon: EMOJIS.star },
  emojis: { label: 'Server emojis', desc: 'Custom emojis in this server', icon: EMOJIS.sparkles },
  inrole: { label: 'In role', desc: 'Members who have a given role — `!list inrole @role`', icon: EMOJIS.badge },
  invoice: { label: 'Voice channel users', desc: 'Members in a voice channel — `!list invoice [#channel]`', icon: EMOJIS.vc },
  joinpos: { label: 'Join order', desc: 'Members ordered by when they joined', icon: EMOJIS.arrow },
  mods: { label: 'Moderators', desc: 'Members with moderation permissions (not admins)', icon: EMOJIS.staff },
  roles: { label: 'Roles', desc: 'Every role, highest first', icon: EMOJIS.crown }
};

const CROSS = EMOJIS.cross;
const err = (message, reason, detail) =>
  message.reply({
    components: [new ContainerBuilder().setAccentColor(0xED4245).addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`${CROSS} | ${reason}` + (detail ? `\n> ${detail}` : '')))],
    flags: V2,
    allowedMentions: { parse: [] }
  }).catch(() => null);

const usagePanel = () => {
  const lines = Object.entries(TYPES).map(([key, t]) => `> \`${config.prefix}list ${key}\` — ${t.desc}`);
  return new ContainerBuilder().setAccentColor(config.embedColor).addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      `- ${EMOJIS.crown} **List Usage**\n` +
      `> Shows lists of members, roles, emojis and more for this server.\n\n` +
      `**Types**\n` + lines.join('\n')
    )
  );
};

const EMPTY_TEXT = {
  activedeveloper: 'No members have the Active Developer badge.',
  admins: 'No administrators found.',
  bans: 'No one is banned in this server.',
  boosters: 'Nobody is boosting this server yet.',
  botemojis: 'The bot cannot see any emojis.',
  bots: 'No bots in this server.',
  early: 'No Early Supporters in this server.',
  emojis: 'This server has no custom emojis.',
  inrole: 'Nobody has this role.',
  invoice: 'Nobody is in that voice channel.',
  mods: 'No moderators found.',
  roles: 'No roles found.'
};

const MODERATION_PERMS = ['KickMembers', 'BanMembers', 'ManageMessages', 'ModerateMembers', 'ManageChannels'];

const mention = id => `<@${id}>`;

// --- text helpers (every user-supplied name passes through these) ---
// Invisible characters: zero-width, bidi controls, filler characters. Removed outright.
const INVISIBLE = /[\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g;
// Control characters: replaced by a space so words do not join
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;

// Make any name safe to show inside a code span or a title
const safe = value => {
  const cleaned = String(value ?? '')
    .replace(INVISIBLE, '')
    .replace(CONTROL, ' ')
    .replace(/`/g, "'")
    .replace(/\p{M}{3,}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '(no name)';
  const chars = Array.from(cleaned);
  return chars.length > 40 ? chars.slice(0, 39).join('') + '…' : cleaned;
};

// Escape Markdown so a name cannot change the formatting of a title or footer
const escapeMd = text => String(text).replace(/([\\*_~|`\[\]>#])/g, '\\$1');
// --- end text helpers ---

// Member list cache: 60 seconds per guild, so paging and repeat lists stay fast
const memberCache = new Map();

async function loadMembers(guild) {
  const cached = memberCache.get(guild.id);
  if (cached && Date.now() - cached.at < MEMBER_CACHE_MS) return cached.members;
  const fetched = await guild.members.fetch().catch(() => null);
  if (!fetched) return null;
  const members = [...fetched.values()];
  memberCache.set(guild.id, { at: Date.now(), members });
  return members;
}

// Each row is { left, fields }: left is shown as-is, then each field in code, separated by " • "
// Users: <@id> → `username` • `id`   Emojis: <emoji> → `<emoji>` • `name` • `id`   Roles: <@&id> → `name` • `id`
async function buildData(type, message, args, client) {
  const guild = message.guild;
  const all = await loadMembers(guild);
  if (!all) return { error: ['Could not load members', 'The bot needs the Server Members intent and permission to read the member list.'] };
  const when = Math.floor(Date.now() / 1000);
  const note = `Generated <t:${when}:R>`;
  const userRow = m => ({ left: mention(m.id), fields: [safe(m.user.username), m.id] });
  const emojiRow = e => {
    const name = e.name || 'unknown';
    const shown = `<${e.animated ? 'a' : ''}:${name}:${e.id}>`;
    return { left: shown, fields: [shown, safe(name), e.id] };
  };

  switch (type) {
    case 'activedeveloper':
      return { title: TYPES[type].label, note, rows: all.filter(m => m.user.flags?.has('ActiveDeveloper')).map(userRow) };
    case 'admins':
      return {
        title: TYPES[type].label, note,
        rows: all.filter(m => !m.user.bot && m.permissions.has(PermissionsBitField.Flags.Administrator)).map(userRow)
      };
    case 'bans': {
      const bans = await guild.bans.fetch().catch(() => null);
      if (!bans) return { error: ['No access to bans', 'The bot needs the Ban Members permission to read the ban list.'] };
      return {
        title: TYPES[type].label, note,
        rows: [...bans.values()].map(b => ({ left: mention(b.user.id), fields: [safe(b.user.username), b.user.id] }))
      };
    }
    case 'boosters':
      return {
        title: TYPES[type].label, note,
        rows: all.filter(m => m.premiumSinceTimestamp)
          .sort((a, b) => a.premiumSinceTimestamp - b.premiumSinceTimestamp).map(userRow)
      };
    case 'botemojis':
      return { title: TYPES[type].label, note, rows: [...client.emojis.cache.values()].map(emojiRow) };
    case 'bots':
      return { title: TYPES[type].label, note, rows: all.filter(m => m.user.bot).map(userRow) };
    case 'createpos':
      return {
        title: TYPES[type].label, note,
        rows: all.slice().sort((a, b) => a.user.createdTimestamp - b.user.createdTimestamp).map(userRow)
      };
    case 'early':
      return { title: TYPES[type].label, note, rows: all.filter(m => m.user.flags?.has('PremiumEarlySupporter')).map(userRow) };
    case 'emojis':
      return { title: TYPES[type].label, note, rows: [...guild.emojis.cache.values()].map(emojiRow) };
    case 'inrole': {
      const token = String(args[0] || '');
      const roleId = (token.match(/^<@&(\d+)>$/) || [])[1] || (/^\d{15,22}$/.test(token) ? token : null);
      const role = roleId ? guild.roles.cache.get(roleId) : guild.roles.cache.find(r => r.name.toLowerCase() === token.toLowerCase());
      if (!role) return { error: ['Role not found', `Usage: \`${config.prefix}list inrole @role\``] };
      return {
        title: `${TYPES[type].label}: ${safe(role.name)}`, note,
        rows: all.filter(m => m.roles.cache.has(role.id)).sort((a, b) => (a.joinedTimestamp || 0) - (b.joinedTimestamp || 0)).map(userRow)
      };
    }
    case 'invoice': {
      let channel = null;
      const token = String(args[0] || '');
      const chId = (token.match(/^<#(\d+)>$/) || [])[1] || (/^\d{15,22}$/.test(token) ? token : null);
      if (chId) channel = guild.channels.cache.get(chId);
      else channel = message.member?.voice?.channel || null;
      if (!channel || !channel.isVoiceBased()) return { error: ['No voice channel', `Join a voice channel or use \`${config.prefix}list invoice #channel\`.`] };
      const inVoice = [...channel.members.values()];
      return {
        title: `${TYPES[type].label}: ${safe(channel.name)}`,
        note: `${inVoice.length} in channel · generated <t:${when}:R>`,
        rows: inVoice.map(userRow)
      };
    }
    case 'joinpos':
      return {
        title: TYPES[type].label, note,
        rows: all.filter(m => m.joinedTimestamp).sort((a, b) => a.joinedTimestamp - b.joinedTimestamp).map(userRow)
      };
    case 'mods':
      return {
        title: TYPES[type].label, note,
        rows: all.filter(m => !m.permissions.has(PermissionsBitField.Flags.Administrator) &&
          MODERATION_PERMS.some(p => m.permissions.has(PermissionsBitField.Flags[p]))).map(userRow)
      };
    case 'roles':
      return {
        title: TYPES[type].label, note,
        rows: [...guild.roles.cache.values()].filter(r => r.id !== guild.id)
          .sort((a, b) => b.position - a.position)
          .map(r => ({ left: `<@&${r.id}>`, fields: [safe(r.name), r.id] }))
      };
  }
  return null;
}

// Components V2 page: title, numbered rows, footer, then the button row
function pageContainer(ctx, page, disabled = false) {
  const { data, type, totalPages, requester } = ctx;
  const start = page * PAGE_SIZE;
  const slice = data.rows.slice(start, start + PAGE_SIZE);
  const body = slice.length
    ? slice.map((r, i) => `**[\`${String(start + i + 1).padStart(2, '0')}\`]**  ${r.left} → ${r.fields.map(f => '`' + safe(f) + '`').join(SEP)}`).join('\n')
    : `${EMPTY_TEXT[type] || 'No entries found.'}`;

  const box = new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `- ${TYPES[type].icon} **${escapeMd(data.title)}** (${data.rows.length})\n` +
      `-# Page ${page + 1} of ${totalPages} · ${data.note}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(body))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `-# Page ${page + 1}/${totalPages} | Requested by ${escapeMd(safe(requester))}`))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`list:${type}:prev`).setEmoji(ICON.prev).setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled || page === 0),
      new ButtonBuilder().setCustomId(`list:${type}:next`).setEmoji(ICON.next).setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled || page >= totalPages - 1),
      new ButtonBuilder().setCustomId(`list:${type}:delete`).setEmoji(ICON.delete).setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled),
      new ButtonBuilder().setCustomId(`list:${type}:jump`).setEmoji(ICON.jump).setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled || totalPages <= 1),
      new ButtonBuilder().setCustomId(`list:${type}:info`).setLabel(`${page + 1}/${totalPages}`).setStyle(ButtonStyle.Secondary).setDisabled(true)
    ));
  return box;
}

module.exports = {
  name: 'list',
  aliases: [],
  async execute(message, args, client) {
    const type = String(args[0] || '').toLowerCase();

    if (!type) return message.reply({ components: [usagePanel()], flags: V2, allowedMentions: { parse: [] } });
    if (!TYPES[type]) {
      return err(message, 'Unknown list type', `Run \`${config.prefix}list\` to see every type.`);
    }

    // Permission-gated lists
    if (type === 'bans' && !message.member.permissions.has(PermissionsBitField.Flags.BanMembers)) {
      return err(message, 'Permission required', 'You need the Ban Members permission to view bans.');
    }

    const data = await buildData(type, message, args.slice(1), client);
    if (!data) return err(message, 'Unknown list type', `Run \`${config.prefix}list\` to see every type.`);
    if (data.error) return err(message, data.error[0], data.error[1]);

    const requester = message.member?.displayName || message.author.username;
    const totalPages = Math.max(1, Math.ceil(data.rows.length / PAGE_SIZE));
    const ctx = { data, type, totalPages, requester };
    let page = 0;

    const sent = await message.reply({
      components: [pageContainer(ctx, page)],
      flags: V2,
      allowedMentions: { parse: [] }
    });

    const collector = sent.createMessageComponentCollector({ time: COLLECT_MS });
    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({ content: `${CROSS} | Only the person who ran this can use these buttons.`, ephemeral: true }).catch(() => {});
        return;
      }

      if (interaction.customId === `list:${type}:delete`) {
        collector.stop('deleted');
        await sent.delete().catch(() => {});
        return;
      }

      if (interaction.customId === `list:${type}:jump`) {
        const modal = new ModalBuilder()
          .setCustomId(`list:${type}:jumpmodal`)
          .setTitle('Jump to page')
          .addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('page')
              .setLabel(`Page number (1 to ${totalPages})`)
              .setStyle(TextInputStyle.Short)
              .setMinLength(1)
              .setMaxLength(4)
              .setRequired(true)
          ));
        await interaction.showModal(modal).catch(() => {});
        const submit = await interaction.awaitModalSubmit({
          time: 60 * 1000,
          filter: s => s.customId === `list:${type}:jumpmodal` && s.user.id === message.author.id
        }).catch(() => null);
        if (!submit) return;

        const wanted = parseInt(submit.fields.getTextInputValue('page'), 10);
        if (!Number.isInteger(wanted) || wanted < 1 || wanted > totalPages) {
          await submit.reply({ content: `${CROSS} | Enter a page between 1 and ${totalPages}.`, ephemeral: true }).catch(() => {});
          return;
        }
        page = wanted - 1;
        await submit.update({ components: [pageContainer(ctx, page)], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
        return;
      }

      if (interaction.customId === `list:${type}:next`) page = Math.min(totalPages - 1, page + 1);
      if (interaction.customId === `list:${type}:prev`) page = Math.max(0, page - 1);
      await interaction.update({
        components: [pageContainer(ctx, page)],
        flags: V2,
        allowedMentions: { parse: [] }
      }).catch(() => {});
    });

    collector.on('end', async (_collected, reason) => {
      if (reason === 'deleted') return;
      await sent.edit({ components: [pageContainer(ctx, page, true)], flags: V2 }).catch(() => {});
    });
  }
};
