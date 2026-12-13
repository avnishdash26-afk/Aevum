'use strict';
// !worldchat: setup, leave, settings, blockword, mute, unmute, block, unblock (server admins), ban, unban (bot owner, network-wide).
const { PermissionFlagsBits } = require('discord.js');
const config = require('../../config');
const { getWorldchat } = require('../../systems/worldchat');

const NO_MENTIONS = { parse: [] };
const reply = (message, content) => message.reply({ content, allowedMentions: NO_MENTIONS });

// The user named by a mention, or by an ID typed after the command.
const userFrom = async (message, idArg) => {
  const mentioned = message.mentions.users.first();
  if (mentioned) return mentioned;
  if (idArg && /^\d{17,20}$/.test(idArg)) return message.client.users.fetch(idArg).catch(() => null);
  return null;
};

module.exports = {
  name: 'worldchat',
  aliases: [],
  category: 'Worldchat',
  description: 'Chat with other servers through webhooks. Server admins mute or block users in their own copy; the bot owner bans network-wide.',
  usage: '<setup #channel | leave | settings | blockword add|remove|list | mute @user | unmute @user | block @user | unblock @user | ban <user ID> | unban <user ID>>',
  async execute(message, args) {
    const wc = getWorldchat();
    if (!wc) return reply(message, 'Worldchat is not running.');
    const sub = (args[0] || '').toLowerCase();
    const isOwner = message.author.id === String(config.ownerId);

    // Network-wide bans: the bot owner only.
    if (sub === 'ban' || sub === 'unban') {
      if (!isOwner) return reply(message, 'Only the bot owner can ban network-wide.');
      const user = await userFrom(message, args[1]);
      if (!user) return reply(message, 'Give a user ID or mention the user.');
      if (sub === 'ban') await wc.ban(user.id, message.author.id);
      else await wc.unban(user.id, message.author.id);
      return reply(message, `${sub === 'ban' ? 'Banned' : 'Unbanned'} \`${user.id}\` ${sub === 'ban' ? 'from' : 'in'} worldchat across the network.`);
    }

    if (!message.guild) return reply(message, 'Use this in a server.');
    if (!message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return reply(message, 'You need the Manage Server permission.');
    }

    if (sub === 'setup') {
      const target = message.mentions.channels.first();
      if (!target || !target.isTextBased()) return reply(message, 'Mention the channel, for example `!worldchat setup #chat`.');
      const me = message.guild.members.me;
      if (!target.permissionsFor(me)?.has([PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory])) {
        return reply(message, 'I need Manage Webhooks, Send Messages and Read Message History in that channel.');
      }
      const webhook = await target.createWebhook({ name: 'Worldchat', reason: 'Worldchat setup' });
      await wc.addHub(message.guild.id, target.id, webhook);
      return reply(message, `Worldchat is now set up in ${target}.`);
    }

    if (sub === 'leave') {
      const hub = wc.hubs.get(message.guild.id);
      if (!hub) return reply(message, 'Worldchat is not set up in this server.');
      await wc.client.fetchWebhook(hub.webhookId).then(w => w.delete('Worldchat leave')).catch(() => {});
      await wc.removeHub(message.guild.id);
      return reply(message, 'Worldchat has been removed from this server.');
    }

    if (sub === 'blockword') {
      if (!wc.hubs.get(message.guild.id)) return reply(message, 'Set worldchat up in this server first.');
      const action = (args[1] || '').toLowerCase();
      const guildId = message.guild.id;
      if (action === 'list') {
        const words = wc.blockWords(guildId);
        return reply(message, words.length ? `Words this server blocks: ${words.map(w => `\`${w}\``).join(', ')}` : 'This server has no blocked words.');
      }
      const word = args.slice(2).join(' ').trim();
      if (!word || !['add', 'remove'].includes(action)) return reply(message, 'Use `!worldchat blockword add <word>`, `remove <word>` or `list`.');
      if (action === 'add') {
        const ok = await wc.addBlockWord(guildId, word, message.author.id);
        return reply(message, ok ? `Blocked \`${word}\` in this server. Messages with it are not sent from here or shown here.` : 'That word has no letters or numbers.');
      }
      const removed = await wc.removeBlockWord(guildId, word, message.author.id);
      return reply(message, removed ? `Removed \`${word}\`.` : 'That word was not on this server\'s list.');
    }

    if (sub === 'settings') {
      if (!wc.hubs.get(message.guild.id)) return reply(message, 'Set worldchat up in this server first.');
      const key = (args[1] || '').toLowerCase();
      const value = (args[2] || '').toLowerCase();
      if (!key) {
        const current = wc.settingsOf(message.guild.id);
        const line = k => `${k}: ${current[k] ? 'on' : 'off'}`;
        return reply(message, [
          '**Worldchat settings for this server**',
          'These control what this server\'s copy shows. Your own messages are not changed.',
          line('emojis') + ' (custom emoji shown as emoji, or by name)',
          line('stickers') + ' (stickers sent as stickers)',
          line('images') + ' (pictures and files)',
          'Links and server invites are blocked for everyone.',
          'Change one with `!worldchat settings <emojis|stickers|images> <on|off>`, and manage words with `!worldchat blockword`.'
        ].join('\n'));
      }
      if (!['emojis', 'stickers', 'images'].includes(key) || !['on', 'off'].includes(value)) {
        return reply(message, 'Use `!worldchat settings <emojis|stickers|images> <on|off>`.');
      }
      await wc.setSetting(message.guild.id, key, value === 'on', message.author.id);
      return reply(message, `${key} is now **${value}** for what this server receives in worldchat.`);
    }

    // Mute hides a user's messages from this server's copy. Block does that too, and stops their reactions being copied here.
    if (['mute', 'unmute', 'block', 'unblock'].includes(sub)) {
      const user = await userFrom(message, args[1]);
      if (!user) return reply(message, 'Mention the user or give their ID.');
      const guildId = message.guild.id;
      if (sub === 'mute') await wc.hide(guildId, user.id, message.author.id);
      if (sub === 'block') {
        await wc.hide(guildId, user.id, message.author.id);
        await wc.block(guildId, user.id, message.author.id);
      }
      if (sub === 'unmute') await wc.unhide(guildId, user.id, message.author.id);
      if (sub === 'unblock') {
        await wc.unhide(guildId, user.id, message.author.id);
        await wc.unblock(guildId, user.id, message.author.id);
      }
      const text = { mute: 'muted in', block: 'blocked in', unmute: 'unmuted in', unblock: 'unblocked in' }[sub];
      return reply(message, `${user.username} is ${text} this server's worldchat.`);
    }

    return reply(message, 'Use `setup #channel`, `leave`, `settings`, `blockword`, `mute @user`, `unmute @user`, `block @user`, `unblock @user`, `ban <user ID>` or `unban <user ID>`.');
  }
};
