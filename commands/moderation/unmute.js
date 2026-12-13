const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags,
} = require('discord.js');

const MAX_API_RETRIES = 4;
const RETRY_BASE_DELAY = 1000;
const MAX_TARGETS = 25;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isRateLimit(error) {
  return (
    error?.status === 429 ||
    error?.code === 429 ||
    Number.isFinite(error?.retryAfter)
  );
}

async function removeTimeoutWithRetry(member, reason) {
  for (let attempt = 0; attempt <= MAX_API_RETRIES; attempt++) {
    try {
      await member.timeout(null, reason);

      return {
        success: true,
      };
    } catch (error) {
      if (!isRateLimit(error) || attempt >= MAX_API_RETRIES) {
        return {
          success: false,
          error,
        };
      }

      const retryAfter = Number.isFinite(error?.retryAfter)
        ? error.retryAfter
        : RETRY_BASE_DELAY * Math.pow(2, attempt);

      await sleep(Math.max(250, retryAfter));
    }
  }

  return {
    success: false,
  };
}

function buildContainer(title, sections = []) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(title)
    );

  for (const section of sections) {
    container
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(section)
      );
  }

  return container;
}

async function resolveMember(guild, input) {
  if (!input) return null;

  let value = String(input).trim();

  // Mention: <@123> or <@!123>
  const mentionMatch = value.match(/^<@!?(\d+)>$/);

  if (mentionMatch) {
    value = mentionMatch[1];
  }

  // Direct Discord ID
  if (/^\d{17,20}$/.test(value)) {
    try {
      return await guild.members.fetch(value);
    } catch {
      return null;
    }
  }

  // Try cached username / display name / global name
  const lowered = value.toLowerCase();

  const cached = guild.members.cache.find(member => {
    return (
      member.user.username.toLowerCase() === lowered ||
      member.user.globalName?.toLowerCase() === lowered ||
      member.displayName.toLowerCase() === lowered
    );
  });

  if (cached) return cached;

  return null;
}

module.exports = {
  name: 'unmute',

  aliases: [
    'untimeout',
    'rtimeout',
  ],

  async execute(message, args) {
    if (!message.guild) return;

    /*
     * ─────────────────────────────────────
     * PERMISSION CHECK
     * ─────────────────────────────────────
     */

    if (!message.member.permissions.has('ModerateMembers')) {
      const container = buildContainer(
        '## Permission Denied',
        [
          '> You need the **Moderate Members** permission to remove timeouts.',
        ]
      );

      return message.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    /*
     * ─────────────────────────────────────
     * ARGUMENT CHECK
     * ─────────────────────────────────────
     */

    if (!args.length) {
      const container = buildContainer(
        '## Usage',
        [
          '**Remove timeout from one user**\n' +
          '> `!unmute @User`',

          '**Remove timeout from multiple users**\n' +
          '> `!unmute @User1 @User2 @User3`',

          '**Aliases**\n' +
          '> `!untimeout @User`\n' +
          '> `!rtimeout @User`',

          '**Note**\n' +
          '> No duration is required. This command simply removes the existing timeout.',
        ]
      );

      return message.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    /*
     * ─────────────────────────────────────
     * LIMIT TARGETS
     * ─────────────────────────────────────
     */

    if (args.length > MAX_TARGETS) {
      const container = buildContainer(
        '## Too Many Users',
        [
          `> You can unmute a maximum of **${MAX_TARGETS} users** at once.`,
          '> Split the users into multiple commands.',
        ]
      );

      return message.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    /*
     * ─────────────────────────────────────
     * RESOLVE MEMBERS
     * ─────────────────────────────────────
     */

    const resolvedMembers = [];
    const unresolvedInputs = [];
    const duplicateIds = new Set();

    for (const input of args) {
      const member = await resolveMember(message.guild, input);

      if (!member) {
        unresolvedInputs.push(input);
        continue;
      }

      if (duplicateIds.has(member.id)) {
        continue;
      }

      duplicateIds.add(member.id);
      resolvedMembers.push(member);
    }

    /*
     * ─────────────────────────────────────
     * NOTHING RESOLVED
     * ─────────────────────────────────────
     */

    if (!resolvedMembers.length) {
      const unresolved = unresolvedInputs
        .map(input => `\`${input}\``)
        .join(', ');

      const container = buildContainer(
        '## No Valid Users',
        [
          '> I could not find any of the specified members.',
          unresolved
            ? `> Not found: ${unresolved}`
            : '> Please provide a valid mention, user ID, username, or display name.',
        ]
      );

      return message.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    /*
     * ─────────────────────────────────────
     * RESULT STORAGE
     * ─────────────────────────────────────
     */

    const successful = [];
    const alreadyUnmuted = [];
    const failed = [];
    const protectedMembers = [];

    /*
     * ─────────────────────────────────────
     * PROCESS USERS
     * ─────────────────────────────────────
     */

    for (const member of resolvedMembers) {
      // Never attempt to timeout/remove timeout from the bot itself.
      if (member.id === message.client.user.id) {
        protectedMembers.push({
          member,
          reason: 'Bot account',
        });
        continue;
      }

      // Server owner cannot be moderated.
      if (member.id === message.guild.ownerId) {
        protectedMembers.push({
          member,
          reason: 'Server owner',
        });
        continue;
      }

      // No active timeout.
      if (!member.communicationDisabledUntilTimestamp) {
        alreadyUnmuted.push(member);
        continue;
      }

      // Discord hierarchy / moderation check.
      if (!member.moderatable) {
        protectedMembers.push({
          member,
          reason: 'Role hierarchy',
        });
        continue;
      }

      const result = await removeTimeoutWithRetry(
        member,
        `Timeout removed by ${message.author.tag}`
      );

      if (result.success) {
        successful.push(member);
      } else {
        failed.push({
          member,
          error: result.error,
        });
      }
    }

    /*
     * ─────────────────────────────────────
     * BUILD SUCCESS LIST
     * ─────────────────────────────────────
     */

    const successText = successful.length
      ? successful
          .map(member => `> <@${member.id}>`)
          .join('\n')
      : '> None';

    const alreadyText = alreadyUnmuted.length
      ? alreadyUnmuted
          .map(member => `> <@${member.id}>`)
          .join('\n')
      : '> None';

    const protectedText = protectedMembers.length
      ? protectedMembers
          .map(
            entry =>
              `> <@${entry.member.id}> — ${entry.reason}`
          )
          .join('\n')
      : '> None';

    const failedText = failed.length
      ? failed
          .map(
            entry =>
              `> <@${entry.member.id}> — Could not remove timeout`
          )
          .join('\n')
      : '> None';

    /*
     * ─────────────────────────────────────
     * FINAL RESPONSE
     * ─────────────────────────────────────
     */

    const container = buildContainer(
      '## Unmute • Complete',
      [
        `**Summary**\n` +
          `> Requested: **${args.length}**\n` +
          `> Found: **${resolvedMembers.length}**\n` +
          `> Unmuted: **${successful.length}**\n` +
          `> Already unmuted: **${alreadyUnmuted.length}**\n` +
          `> Protected: **${protectedMembers.length}**\n` +
          `> Failed: **${failed.length}**`,

        `**Successfully Unmuted**\n${successText}`,

        `**Already Unmuted**\n${alreadyText}`,

        `**Protected / Not Moderatable**\n${protectedText}`,

        `**Failed**\n${failedText}`,
      ]
    );

    /*
     * ─────────────────────────────────────
     * UNRESOLVED USERS
     * ─────────────────────────────────────
     */

    if (unresolvedInputs.length) {
      const unresolvedText = unresolvedInputs
        .map(input => `\`${input}\``)
        .join(', ');

      container
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            `**Users Not Found**\n> ${unresolvedText}`
          )
        );
    }

    /*
     * ─────────────────────────────────────
     * SEND RESULT
     * ─────────────────────────────────────
     */

    return message.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
    });
  },
};