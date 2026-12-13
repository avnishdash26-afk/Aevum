'use strict';
const { ContainerBuilder, MessageFlags, PermissionsBitField, TextDisplayBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };
const MAX_LENGTH = 32;
const COOLDOWN_MS = 5000;

const cooldowns = new Map();

const card = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorCard = (reason, detail) =>
  card(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usageCard = () =>
  card(
    `- ${EMOJIS.dev} **Nickname**\n` +
    `> \`${config.prefix}nick @user <name>\` — change a member's nickname\n` +
    `> \`${config.prefix}nick @user\` — reset their nickname\n` +
    `> \`${config.prefix}nick me <name>\` — change your own nickname`
  );

module.exports = {
  name: 'nick',
  aliases: [],
  async execute(message, args) {
    if (!message.guild) {
      return message.reply({ components: [errorCard('Server only', 'Nicknames can only be changed in a server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (args.length === 0) {
      return message.reply({ components: [usageCard()], flags: V2, allowedMentions: NO_MENTIONS });
    }

    // Cooldown per user (14)
    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      return message.reply({ components: [errorCard('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: NO_MENTIONS });
    }
    cooldowns.set(message.author.id, Date.now());

    const actor = message.member;
    const isOwner = message.author.id === message.guild.ownerId;
    const isSelf = args[0].toLowerCase() === 'me';

    // Who is being renamed
    let target;
    if (isSelf) {
      target = actor;
      if (!actor.permissions.has(PermissionsBitField.Flags.ChangeNickname)) {
        return message.reply({ components: [errorCard('Permission required', 'You need Change Nickname to change your own nickname.')], flags: V2, allowedMentions: NO_MENTIONS });
      }
    } else {
      target = message.mentions.members.first();
      if (!target) {
        return message.reply({ components: [errorCard('Member not found', `Mention a member, or use \`${config.prefix}nick me <name>\`.`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      if (!actor.permissions.has(PermissionsBitField.Flags.ManageNicknames)) {
        return message.reply({ components: [errorCard('Permission required', 'You need Manage Nicknames to change someone else\'s nickname.')], flags: V2, allowedMentions: NO_MENTIONS });
      }
    }

    // The new name. No name after the member means reset (2).
    const nameArgs = args.slice(1);
    const hasName = nameArgs.length > 0;
    const name = nameArgs.join(' ').trim();

    // Only names Discord cannot accept (9): empty or spaces only
    if (hasName && !name) {
      return message.reply({ components: [errorCard('Invalid nickname', 'A nickname cannot be empty or only spaces.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    // Length (4)
    if (name.length > MAX_LENGTH) {
      return message.reply({ components: [errorCard('Nickname too long', `Nicknames can be up to ${MAX_LENGTH} characters.`)], flags: V2, allowedMentions: NO_MENTIONS });
    }
    // No mentions in the nickname (10)
    if (/<@|<#|@everyone|@here/.test(name)) {
      return message.reply({ components: [errorCard('Invalid nickname', 'A nickname cannot contain mentions.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    // The server owner's nickname can only be changed by the owner (8)
    if (target.id === message.guild.ownerId && !isOwner && target.id !== actor.id) {
      return message.reply({ components: [errorCard('Not allowed', 'Only the server owner can change the owner\'s nickname.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    // Role order (7): you cannot change someone whose top role is equal to or above yours
    if (!isOwner && target.id !== actor.id && target.roles.highest.position >= actor.roles.highest.position) {
      return message.reply({ components: [errorCard('Not allowed', 'That member has the same or a higher role than you.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    // The bot needs Manage Nicknames (6), and its role must be above the member's
    const me = message.guild.members.me;
    if (!me.permissions.has(PermissionsBitField.Flags.ManageNicknames)) {
      return message.reply({ components: [errorCard('I am missing permissions', 'The bot needs Manage Nicknames.')], flags: V2, allowedMentions: NO_MENTIONS });
    }
    if (target.id !== message.guild.ownerId && target.roles.highest.position >= me.roles.highest.position) {
      return message.reply({ components: [errorCard('I cannot change that nickname', 'The bot\'s role must be above the member\'s highest role.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    await target.setNickname(hasName ? name : null, `Nickname set by ${message.author.tag || message.author.username}`).catch(() => {
      message.reply({ components: [errorCard('Could not change nickname', 'Discord did not accept this change.')], flags: V2, allowedMentions: NO_MENTIONS }).catch(() => {});
    });
  }
};
