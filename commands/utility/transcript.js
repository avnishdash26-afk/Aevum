'use strict';
// !transcript: a text record of messages in this channel.
// Reply to a message: from the replied message to the command (the number is ignored).
// Give a number: that many messages before the command. With neither, the last 50 messages.
const { AttachmentBuilder, PermissionFlagsBits } = require('discord.js');
const config = require('../../config');
const { gather, buildText, MAX_MESSAGES, DEFAULT_COUNT } = require('../../utils/transcript');

const NEEDED_TO_READ = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];

const shape = m => ({
  id: m.id,
  createdAt: m.createdAt,
  author: { id: m.author.id, username: m.author.username, bot: m.author.bot },
  content: m.content,
  attachments: [...m.attachments.values()].map(a => ({ name: a.name, url: a.url })),
  embeds: m.embeds.length,
  reference: m.reference?.messageId || null,
  edited: Boolean(m.editedAt)
});

module.exports = {
  name: 'transcript',
  aliases: [],
  category: 'Utility',
  description: 'Makes a text file of this channel. Reply to a message to go from it to here, or give a number.',
  usage: '[number] (or reply to a message)',
  async execute(message, args) {
    if (!message.guild) return message.reply('Transcripts work in a server channel.');
    const isOwner = message.author.id === String(config.ownerId);
    if (!isOwner && !message.member?.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return message.reply('You need the Manage Messages permission to make a transcript.');
    }
    const me = message.guild.members.me;
    if (!message.channel.permissionsFor(me)?.has(NEEDED_TO_READ)) {
      return message.reply('I need View Channel and Read Message History in this channel.');
    }

    const channel = message.channel;
    let count = null;
    let stopId = null;

    if (message.reference?.messageId) {
      // A reply: from the replied message to the command. The number is ignored.
      const replied = await channel.messages.fetch(message.reference.messageId).catch(() => null);
      if (!replied) return message.reply('I could not find the message you replied to.');
      stopId = replied.id;
    } else {
      if (args[0]) {
        const n = parseInt(args[0].replace('#', ''), 10);
        if (!Number.isFinite(n) || n < 1) return message.reply('The number must be 1 or more.');
        count = Math.min(n, MAX_MESSAGES);
      } else {
        count = DEFAULT_COUNT;
      }
    }

    const { messages, reachedStop } = await gather({
      commandId: message.id,
      count,
      stopId,
      fetchOlder: async before => {
        const page = await channel.messages.fetch({ limit: 100, before });
        return [...page.values()].map(shape);
      }
    });

    const text = buildText({
      channelName: channel.name,
      guildName: message.guild.name,
      messages,
      requestedBy: `${message.author.username} (${message.author.id})`,
      startId: stopId
    });
    const name = `transcript-${channel.name}-${Date.now()}.txt`;
    const note = stopId && !reachedStop ? ' The replied message is more than 1000 messages back, so the transcript stops at the limit.' : '';
    return message.reply({
      content: `Transcript of ${messages.length} message(s) in this channel.${note}`,
      files: [new AttachmentBuilder(Buffer.from(text, 'utf8'), { name })],
      allowedMentions: { parse: [] }
    });
  }
};
