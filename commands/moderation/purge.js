const {
  PermissionsBitField,
  EmbedBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MessageFlags
} = require('discord.js');

const LINK_REGEX = /https?:\/\//i;
const EMOJI_REGEX = /<a?:\w+:\d+>/;

const MAX_SCAN = 500;
const MAX_PURGE = 100;

/* ─────────────────────────────────────────────
   COMPONENTS V2 HELPERS
───────────────────────────────────────────── */

function createUsageComponents() {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
`**- Purge Command Usage**

**Basic Commands:**
> \`!purge [amount]\` - Deletes the specified number of messages
> \`!purge @username [amount]\` - Deletes messages from the specified user

**Filter Commands:**
> \`!purge bots [amount/all]\` - Deletes all bot messages
> \`!purge links [amount/all]\` - Deletes messages with links
> \`!purge pics [amount/all]\` - Deletes messages with pictures or videos
> \`!purge files [amount/all]\` - Deletes messages with files
> \`!purge embeds [amount/all]\` - Deletes messages with embeds
> \`!purge emoji [amount/all]\` - Deletes messages containing emojis
> \`!purge contains [amount/all] [text]\` - Deletes messages containing text

**Reply Commands:**
> \`!purge until\` - Deletes all messages until replied message
> \`!purge this\` - Deletes the replied message

**Note:** Maximum 100 messages per command
**all** = Deletes up to the most recent 100 matching messages.`
      )
    );

  return container;
}

function createSuccessComponents(message, deletedCount, deletedMessages = []) {
  const userCounts = new Map();

  for (const msg of deletedMessages) {
    const userId = msg.author?.id;

    if (!userId) continue;

    const displayName =
      msg.member?.displayName ||
      msg.author?.globalName ||
      msg.author?.username ||
      'Unknown User';

    if (!userCounts.has(userId)) {
      userCounts.set(userId, {
        name: displayName,
        count: 0
      });
    }

    userCounts.get(userId).count++;
  }

  const users = [...userCounts.values()]
    .sort((a, b) => b.count - a.count);

  const lines = [
    `<:Tick:1532335433344618506> | Deleted **${deletedCount}** message(s).`
  ];

  if (users.length > 0) {
    lines.push('');

    const shownUsers = users.slice(0, 10);

    for (const user of shownUsers) {
      lines.push(`**${user.name}:** ${user.count}`);
    }

    if (users.length > 10) {
      const remainingUsers = users.slice(10);

      const remainingMessageCount =
        remainingUsers.reduce(
          (total, user) => total + user.count,
          0
        );

      lines.push(
        '',
        `**+ ${remainingUsers.length} more users:** ${remainingMessageCount} messages`
      );
    }
  }

  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        lines.join('\n')
      )
    );
}

function createErrorComponents(text) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `<:cross_1:1532334574154289225> | ${text}`
      )
    );
}

/* ─────────────────────────────────────────────
   EMBED HELPERS
   Used for error responses that are not success
   responses.
───────────────────────────────────────────── */

function createErrorEmbed(message, text) {
  return new EmbedBuilder()
    .setColor(0x2b2d31)
    .setDescription(`<:cross_1:1532334574154289225> | ${text}`);
}

/* ─────────────────────────────────────────────
   FILTERS
───────────────────────────────────────────── */

function buildFilter(filterType, extra) {

  switch (filterType) {

    case 'bots':
      return msg => msg.author.bot;

    case 'user':
      return msg => msg.author.id === extra;

    case 'contains':
      return msg =>
        msg.content
          .toLowerCase()
          .includes(extra.toLowerCase());

    case 'links':
      return msg => LINK_REGEX.test(msg.content);

    case 'images':
      return msg =>
        msg.attachments.some(a =>
          a.contentType?.startsWith('image/')
        );

    case 'files':
      return msg =>
        msg.attachments.size > 0;

    case 'embeds':
      return msg =>
        msg.embeds.length > 0;

    case 'emoji':
      return msg =>
        EMOJI_REGEX.test(msg.content);

    default:
      return () => true;
  }
}

/* ─────────────────────────────────────────────
   USER ID
───────────────────────────────────────────── */

function extractUserId(token) {

  if (!token) return null;

  const mentionMatch =
    token.match(/^<@!?(\d+)>$/);

  if (mentionMatch) {
    return mentionMatch[1];
  }

  if (/^\d{15,20}$/.test(token)) {
    return token;
  }

  return null;
}

/* ─────────────────────────────────────────────
   AMOUNT / ALL PARSER
───────────────────────────────────────────── */

function parsePurgeAmount(value) {

  if (!value) {
    return null;
  }

  if (value.toLowerCase() === 'all') {
    return MAX_PURGE;
  }

  const amount = parseInt(value, 10);

  if (isNaN(amount)) {
    return null;
  }

  return amount;
}

/* ─────────────────────────────────────────────
   FETCH MATCHING MESSAGES
───────────────────────────────────────────── */

async function collectMatchingMessages(
  channel,
  count,
  filterFn,
  commandMessage
) {

  const collected = [];

  let beforeId;
  let scanned = 0;

  while (
    collected.length < count &&
    scanned < MAX_SCAN
  ) {

    const options = {
      limit: 100
    };

    if (beforeId) {
      options.before = beforeId;
    }

    const batch =
      await channel.messages.fetch(options);

    if (batch.size === 0) {
      break;
    }

    for (const msg of batch.values()) {

      // Never delete pinned messages
      if (msg.pinned) continue;

      // Never delete the purge command itself
      if (msg.id === commandMessage.id) continue;

      if (filterFn(msg)) {
        collected.push(msg);
      }

      if (collected.length >= count) {
        break;
      }
    }

    beforeId = batch.last()?.id;

    scanned += batch.size;
  }

  return collected.slice(0, count);
}

/* ─────────────────────────────────────────────
   DELETE MESSAGES
───────────────────────────────────────────── */

async function deleteMessages(
  channel,
  messages
) {

  if (!messages.length) {
    return 0;
  }

  let deletedCount = 0;

  /*
   Discord bulk deletion only works for messages
   newer than 14 days.

   Recent messages are bulk deleted.
   Older messages are deleted individually.
  */

  const recent = [];
  const old = [];

  const FOURTEEN_DAYS =
    14 * 24 * 60 * 60 * 1000;

  for (const msg of messages) {

    if (
      Date.now() - msg.createdTimestamp <
      FOURTEEN_DAYS
    ) {
      recent.push(msg);
    } else {
      old.push(msg);
    }
  }

  /* ───────── RECENT ───────── */

  for (let i = 0; i < recent.length; i += 100) {

    const chunk =
      recent.slice(i, i + 100);

    try {

      const deleted =
        await channel.bulkDelete(
          chunk,
          true
        );

      deletedCount += deleted.size;

    } catch {

      // Fallback to individual deletion
      for (const msg of chunk) {

        try {

          await msg.delete();

          deletedCount++;

        } catch {}
      }
    }
  }

  /* ───────── OLD ───────── */

  for (const msg of old) {

    try {

      await msg.delete();

      deletedCount++;

    } catch {}
  }

  return deletedCount;
}

/* ─────────────────────────────────────────────
   UNTIL COMMAND
───────────────────────────────────────────── */

async function collectUntilMessage(
  channel,
  commandMessage,
  targetMessage
) {

  const collected = [];

  let beforeId;
  let scanned = 0;

  while (scanned < MAX_SCAN) {

    const options = {
      limit: 100
    };

    if (beforeId) {
      options.before = beforeId;
    }

    const batch =
      await channel.messages.fetch(options);

    if (batch.size === 0) {
      break;
    }

    for (const msg of batch.values()) {

      // Stop when the replied message is reached
      if (msg.id === targetMessage.id) {

        if (!msg.pinned) {
          collected.push(msg);
        }

        return collected.slice(
          0,
          MAX_PURGE
        );
      }

      // Do not include purge command
      if (msg.id === commandMessage.id) {
        continue;
      }

      // Do not delete pinned messages
      if (msg.pinned) {
        continue;
      }

      collected.push(msg);

      if (collected.length >= MAX_PURGE) {
        return collected;
      }
    }

    beforeId = batch.last()?.id;

    scanned += batch.size;
  }

  return collected.slice(
    0,
    MAX_PURGE
  );
}

/* ─────────────────────────────────────────────
   MAIN COMMAND
───────────────────────────────────────────── */

module.exports = {

  name: 'purge',

  aliases: ['clear'],

  async execute(message, args) {

    /* ───────── PERMISSIONS ───────── */

    if (
      !message.member.permissions.has(
        PermissionsBitField.Flags.ManageMessages
      )
    ) {

      const error =
        createErrorEmbed(
          message,
          'You need the **Manage Messages** permission to use this command.'
        );

      await message.reply({
        embeds: [error]
      });

      return;
    }

    if (
      !message.guild.members.me.permissions.has(
        PermissionsBitField.Flags.ManageMessages
      )
    ) {

      const error =
        createErrorEmbed(
          message,
          'I need the **Manage Messages** permission to do that.'
        );

      await message.reply({
        embeds: [error]
      });

      return;
    }

    /* ───────── NO ARGUMENTS ───────── */

    if (args.length === 0) {

      await message.reply({
        components: [
          createUsageComponents()
        ],
        flags:
          MessageFlags.IsComponentsV2
      });

      return;
    }

    const first =
      args[0].toLowerCase();

    /* ───────── !purge this ───────── */

    if (first === 'this') {

      if (!message.reference?.messageId) {

        await message.reply({
          embeds: [
            createErrorEmbed(
              message,
              'Please reply to a message to use `!purge this`.'
            )
          ]
        });

        return;
      }

      let target;

      try {

        target =
          await message.channel.messages.fetch(
            message.reference.messageId
          );

      } catch {

        await message.reply({
          embeds: [
            createErrorEmbed(
              message,
              'The replied message could not be found.'
            )
          ]
        });

        return;
      }

      if (target.pinned) {

        await message.reply({
          embeds: [
            createErrorEmbed(
              message,
              'The replied message is pinned and cannot be deleted.'
            )
          ]
        });

        return;
      }

      await message.delete().catch(
        () => {}
      );

      const deleted =
        await deleteMessages(
          message.channel,
          [target]
        );

      if (deleted === 0) {

        const error =
          await message.channel.send({
            components: [
              createErrorComponents(
                'I could not delete the replied message.'
              )
            ],
            flags:
              MessageFlags.IsComponentsV2
          });

        setTimeout(
          () =>
            error.delete().catch(
              () => {}
            ),
          10000
        );

        return;
      }

      const notice =
        await message.channel.send({
          components: [
            createSuccessComponents(
              message,
              deleted,
              [target]
            )
          ],
          flags:
            MessageFlags.IsComponentsV2
        });

      setTimeout(
        () =>
          notice.delete().catch(
            () => {}
          ),
        10000
      );

      return;
    }

    /* ───────── !purge until ───────── */

    if (first === 'until') {

      if (!message.reference?.messageId) {

        await message.reply({
          embeds: [
            createErrorEmbed(
              message,
              'Please reply to a message to use `!purge until`.'
            )
          ]
        });

        return;
      }

      let target;

      try {

        target =
          await message.channel.messages.fetch(
            message.reference.messageId
          );

      } catch {

        await message.reply({
          embeds: [
            createErrorEmbed(
              message,
              'The replied message could not be found.'
            )
          ]
        });

        return;
      }

      const matches =
        await collectUntilMessage(
          message.channel,
          message,
          target
        );

      if (matches.length === 0) {

        await message.reply({
          embeds: [
            createErrorEmbed(
              message,
              'No messages were found to delete.'
            )
          ]
        });

        return;
      }

      await message.delete().catch(
        () => {}
      );

      const deleted =
        await deleteMessages(
          message.channel,
          matches
        );

      const notice =
        await message.channel.send({
          components: [
            createSuccessComponents(
              message,
              deleted,
              matches
            )
          ],
          flags:
            MessageFlags.IsComponentsV2
        });

      setTimeout(
        () =>
          notice.delete().catch(
            () => {}
          ),
        10000
      );

      return;
    }

    /* ───────── FILTERS ───────── */

    const FILTERS = [
      'bots',
      'contains',
      'links',
      'pics',
      'images',
      'files',
      'embeds',
      'emoji'
    ];

    let filterType = null;
    let filterExtra = null;
    let count = null;

    /* ───────── USER PURGE ───────── */

    const mentionedUserId =
      extractUserId(args[0]);

    if (mentionedUserId) {

      filterType = 'user';

      count =
        parsePurgeAmount(args[1]);

      if (count === null) {

        await message.reply({
          embeds: [
            createErrorEmbed(
              message,
              'Please provide a valid number of messages or `all` after the user mention.'
            )
          ]
        });

        return;
      }
    }

    /* ───────── FILTER COMMAND ───────── */

    else if (
      FILTERS.includes(first)
    ) {

      filterType =
        first === 'pics'
          ? 'images'
          : first;

      /* ───────── CONTAINS ───────── */

      if (
        filterType === 'contains'
      ) {

        count =
          parsePurgeAmount(args[1]);

        if (count === null) {

          await message.reply({
            embeds: [
              createErrorEmbed(
                message,
                'Please provide a valid number of messages or `all` for `contains`.'
              )
            ]
          });

          return;
        }

        filterExtra =
          args.slice(2).join(' ');

        if (!filterExtra) {

          await message.reply({
            embeds: [
              createErrorEmbed(
                message,
                'Please provide text for `contains`.'
              )
            ]
          });

          return;
        }
      }

      /* ───────── OTHER FILTERS ───────── */

      else {

        count =
          parsePurgeAmount(args[1]);

        if (count === null) {

          await message.reply({
            embeds: [
              createErrorEmbed(
                message,
                `Please provide a valid number of messages or \`all\` for \`!purge ${first}\`.`
              )
            ]
          });

          return;
        }
      }
    }

    /* ───────── NORMAL PURGE ───────── */

    else {

      count =
        parsePurgeAmount(args[0]);

      if (count === null) {

        await message.reply({
          embeds: [
            createErrorEmbed(
              message,
              'Please provide a valid number of messages.'
            )
          ]
        });

        return;
      }
    }

    /* ───────── COUNT VALIDATION ───────── */

    if (count < 1) {

      await message.reply({
        embeds: [
          createErrorEmbed(
            message,
            'The number of messages must be at least **1**.'
          )
        ]
      });

      return;
    }

    if (count > MAX_PURGE) {

      await message.reply({
        embeds: [
          createErrorEmbed(
            message,
            'You can delete a maximum of **100 messages per command**.'
          )
        ]
      });

      return;
    }

    /* ───────── COLLECT ───────── */

    await message.delete().catch(
      () => {}
    );

    const filterFn =
      buildFilter(
        filterType,
        filterExtra || mentionedUserId
      );

    const matches =
      await collectMatchingMessages(
        message.channel,
        count,
        filterFn,
        message
      );

    if (matches.length === 0) {

      const notice =
        await message.channel.send({
          components: [
            createErrorComponents(
              filterType === 'user'
                ? 'No messages from that user were found.'
                : filterType
                  ? `No messages matching **${filterType}** were found.`
                  : 'No messages were found to delete.'
            )
          ],
          flags:
            MessageFlags.IsComponentsV2
        });

      setTimeout(
        () =>
          notice.delete().catch(
            () => {}
          ),
        10000
      );

      return;
    }

    /* ───────── DELETE ───────── */

    const deletedCount =
      await deleteMessages(
        message.channel,
        matches
      );

    /* ───────── SUCCESS ───────── */

    const notice =
      await message.channel.send({
        components: [
          createSuccessComponents(
            message,
            deletedCount,
            matches
          )
        ],
        flags:
          MessageFlags.IsComponentsV2
      });

    setTimeout(
      () =>
        notice.delete().catch(
          () => {}
        ),
      10000
    );
  }
};