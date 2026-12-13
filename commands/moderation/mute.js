const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags,
} = require('discord.js');

const MAX_TIMEOUT = 28 * 24 * 60 * 60 * 1000;

// --------------------------------------------------
// Duration parser
// --------------------------------------------------

function parseDuration(input) {
  if (!input) return null;

  const match = String(input)
    .trim()
    .toLowerCase()
    .match(/^(\d+)(s|m|h|d|w)$/);

  if (!match) return null;

  const value = Number(match[1]);
  const unit = match[2];

  if (!Number.isFinite(value) || value <= 0) return null;

  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
  };

  const duration = value * multipliers[unit];

  if (duration > MAX_TIMEOUT) return null;

  return duration;
}

function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);

  if (seconds < 60) {
    return `${seconds}s`;
  }

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) {
    return `${minutes}m`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours}h`;
  }

  const days = Math.floor(hours / 24);

  if (days < 7) {
    return `${days}d`;
  }

  return `${Math.floor(days / 7)}w`;
}

// --------------------------------------------------
// User extraction
// --------------------------------------------------

function extractUserId(token) {
  if (!token) return null;

  const mention = token.match(/^<@!?(\d+)>$/);

  if (mention) {
    return mention[1];
  }

  if (/^\d{17,20}$/.test(token)) {
    return token;
  }

  return null;
}

// --------------------------------------------------
// Components
// --------------------------------------------------

function errorContainer(title, text) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## ${title}\n> ${text}`
      )
    );
}

function successContainer(title, lines) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`## ${title}`)
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
    );

  for (const line of lines) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(line)
    );
  }

  return container;
}

// --------------------------------------------------
// Permissions
// --------------------------------------------------

function canModerate(message) {
  if (!message.guild) return false;

  return message.member.permissions.has('ModerateMembers');
}

function isManageable(message, member) {
  if (!member) return false;

  if (member.id === message.guild.ownerId) {
    return false;
  }

  if (member.id === message.client.user.id) {
    return false;
  }

  if (!member.moderatable) {
    return false;
  }

  return true;
}

// --------------------------------------------------
// MUTING
// --------------------------------------------------

async function mute(message, args) {
  if (!canModerate(message)) {
    return message.reply({
      components: [
        errorContainer(
          'Permission Denied',
          'You need the **Moderate Members** permission to use this command.'
        ),
      ],
      flags: MessageFlags.IsComponentsV2,
    });
  }

  if (!args.length) {
    return message.reply({
      components: [
        errorContainer(
          'Missing Arguments',
          'Usage: `!mute <user> <duration>`\nExample: `!mute @User 10m`'
        ),
      ],
      flags: MessageFlags.IsComponentsV2,
    });
  }

  let duration = null;
  const userIds = [];

  for (const token of args) {
    const parsedDuration = parseDuration(token);

    if (parsedDuration !== null) {
      if (duration !== null) {
        return message.reply({
          components: [
            errorContainer(
              'Multiple Durations',
              'Please provide only **one duration**.'
            ),
          ],
          flags: MessageFlags.IsComponentsV2,
        });
      }

      duration = parsedDuration;
      continue;
    }

    const userId = extractUserId(token);

    if (userId) {
      if (!userIds.includes(userId)) {
        userIds.push(userId);
      }

      continue;
    }

    return message.reply({
      components: [
        errorContainer(
          'Invalid Argument',
          `I couldn't understand \`${token}\`.\nUse a user mention, user ID, or duration such as \`10m\`.`
        ),
      ],
      flags: MessageFlags.IsComponentsV2,
    });
  }

  if (!duration) {
    return message.reply({
      components: [
        errorContainer(
          'Missing Duration',
          'Please provide a duration such as `10s`, `10m`, `1h`, `1d`, or `1w`.'
        ),
      ],
      flags: MessageFlags.IsComponentsV2,
    });
  }

  if (!userIds.length) {
    return message.reply({
      components: [
        errorContainer(
          'Missing User',
          'Please provide at least one user mention or user ID.'
        ),
      ],
      flags: MessageFlags.IsComponentsV2,
    });
  }

  const results = {
    success: [],
    failed: [],
    skipped: [],
  };

  for (const userId of userIds) {
    let member;

    try {
      member = await message.guild.members.fetch(userId);
    } catch {
      results.failed.push({
        id: userId,
        reason: 'User is not in this server.',
      });

      continue;
    }

    if (!isManageable(message, member)) {
      results.skipped.push({
        member,
        reason: 'Not manageable.',
      });

      continue;
    }

    try {
      await member.timeout(
        duration,
        `Timeout by ${message.author.tag}`
      );

      results.success.push(member);
    } catch (error) {
      results.failed.push({
        member,
        reason: error.message || 'Discord rejected the timeout.',
      });
    }
  }

  const lines = [];

  if (results.success.length) {
    lines.push(
      `**Timed out:** ${results.success
        .map(member => member.toString())
        .join(', ')}`
    );
  }

  if (results.skipped.length) {
    lines.push(
      `**Skipped:** ${results.skipped
        .map(item => item.member.toString())
        .join(', ')}`
    );
  }

  if (results.failed.length) {
    lines.push(
      `**Failed:** ${results.failed
        .map(item => `<@${item.id || item.member?.id}>`)
        .join(', ')}`
    );
  }

  lines.push(
    `**Duration:** ${formatDuration(duration)}`,
    `**Total:** ${userIds.length} • **Successful:** ${results.success.length} • **Failed:** ${results.failed.length} • **Skipped:** ${results.skipped.length}`
  );

  return message.reply({
    components: [
      successContainer('Timeout Results', lines),
    ],
    flags: MessageFlags.IsComponentsV2,
  });
}

// --------------------------------------------------
// COMMAND EXPORT
// --------------------------------------------------

module.exports = {
  name: 'mute',

  aliases: [
    'timeout',
  ],

  async execute(message, args) {
    return mute(message, args);
  },
};