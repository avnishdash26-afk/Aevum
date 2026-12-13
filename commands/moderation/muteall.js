const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags,
} = require('discord.js');

// ============================================================
// CONFIGURATION
// ============================================================

const BATCH_SIZE = 5;

// Delay between completed batches.
// 100 = 0.1 second
const BATCH_DELAY = 100;

// Progress message will not be edited more often than this.
const PROGRESS_UPDATE_INTERVAL = 750;

// Discord/API retry settings.
const MAX_API_RETRIES = 4;
const RETRY_BASE_DELAY = 1000;

const MAX_TIMEOUT = 28 * 24 * 60 * 60 * 1000;

// ============================================================
// DURATION
// ============================================================

function parseDuration(input) {
  if (!input) return null;

  const match = String(input)
    .trim()
    .toLowerCase()
    .match(/^(\d+)(s|m|h|d|w)$/);

  if (!match) return null;

  const value = Number(match[1]);

  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
  };

  const duration = value * multipliers[match[2]];

  if (!Number.isFinite(duration) || duration <= 0) {
    return null;
  }

  if (duration > MAX_TIMEOUT) {
    return null;
  }

  return duration;
}

// ============================================================
// FORMATTERS
// ============================================================

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) {
    return 'Calculating...';
  }

  let seconds = Math.ceil(ms / 1000);

  if (seconds < 60) {
    return `${seconds}s`;
  }

  const minutes = Math.floor(seconds / 60);
  seconds %= 60;

  if (minutes < 60) {
    return seconds > 0
      ? `${minutes}m ${seconds}s`
      : `${minutes}m`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  if (hours < 24) {
    return remainingMinutes > 0
      ? `${hours}h ${remainingMinutes}m`
      : `${hours}h`;
  }

  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;

  return remainingHours > 0
    ? `${days}d ${remainingHours}h`
    : `${days}d`;
}

function formatSpeed(speed) {
  if (!Number.isFinite(speed) || speed <= 0) {
    return 'Calculating...';
  }

  return `${speed.toFixed(1)} members/s`;
}

function progressBar(current, total, size = 24) {
  if (!total) {
    return '█'.repeat(size);
  }

  const percentage = Math.min(current / total, 1);
  const filled = Math.round(percentage * size);

  return (
    '█'.repeat(filled) +
    '░'.repeat(size - filled)
  );
}

// ============================================================
// SLEEP
// ============================================================

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ============================================================
// API OPERATION WITH RATE-LIMIT RETRIES
// ============================================================

async function timeoutWithRetry(member, duration, reason) {
  for (let attempt = 0; attempt <= MAX_API_RETRIES; attempt++) {
    try {
      await member.timeout(duration, reason);

      return {
        success: true,
      };
    } catch (error) {
      const isRateLimit =
        error?.status === 429 ||
        error?.code === 429 ||
        Number.isFinite(error?.retryAfter);

      if (!isRateLimit || attempt >= MAX_API_RETRIES) {
        return {
          success: false,
          error,
        };
      }

      const retryAfter =
        Number.isFinite(error?.retryAfter)
          ? error.retryAfter
          : RETRY_BASE_DELAY * Math.pow(2, attempt);

      await sleep(
        Math.max(250, retryAfter)
      );
    }
  }

  return {
    success: false,
  };
}

// ============================================================
// PROGRESS UI
// ============================================================

function buildProgress({
  duration,
  total,
  processed,
  success,
  failed,
  skipped,
  startedAt,
  finished = false,
}) {
  const percentage = total
    ? Math.min(
        100,
        Math.floor((processed / total) * 100)
      )
    : 100;

  const elapsed =
    Date.now() - startedAt;

  const speed =
    elapsed > 0
      ? processed / (elapsed / 1000)
      : 0;

  const remaining =
    Math.max(total - processed, 0);

  const eta =
    speed > 0
      ? (remaining / speed) * 1000
      : 0;

  const title = finished
    ? '## Timeout All • Complete'
    : '## Timeout All • In Progress';

  const etaText = finished
    ? 'Complete'
    : processed === 0
      ? 'Calculating...'
      : formatDuration(eta);

  const elapsedText =
    formatDuration(elapsed);

  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(title)
    )

    .addSeparatorComponents(
      new SeparatorBuilder()
    )

    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**Progress**\n` +
        `> ${progressBar(processed, total)} **${percentage}%**\n` +
        `> **${processed} / ${total}** members`
      )
    )

    .addSeparatorComponents(
      new SeparatorBuilder()
    )

    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**Live Statistics**\n` +
        `> Successful: **${success}**\n` +
        `> Failed: **${failed}**\n` +
        `> Skipped: **${skipped}**\n` +
        `> Speed: **${formatSpeed(speed)}**\n` +
        `> Elapsed: **${elapsedText}**\n` +
        `> Estimated remaining: **${etaText}**`
      )
    )

    .addSeparatorComponents(
      new SeparatorBuilder()
    )

    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**Settings**\n` +
        `> Batch size: **${BATCH_SIZE}**\n` +
        `> Batch delay: **${BATCH_DELAY}ms**\n` +
        `> Timeout: **${formatDuration(duration)}**`
      )
    );
}

// ============================================================
// COMMAND
// ============================================================

module.exports = {
  name: 'muteall',

  aliases: ['timeoutall'],

  async execute(message, args) {
    if (!message.guild) return;

    // ========================================================
    // PERMISSION
    // ========================================================

    if (
      !message.member.permissions.has(
        'ModerateMembers'
      )
    ) {
      return message.reply({
        components: [
          new ContainerBuilder()
            .addTextDisplayComponents(
              new TextDisplayBuilder().setContent(
                '## Permission Denied\n' +
                '> You need **Moderate Members** permission.'
              )
            ),
        ],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    // ========================================================
    // USAGE
    // ========================================================

    if (args.length !== 1) {
      return message.reply({
        components: [
          new ContainerBuilder()
            .addTextDisplayComponents(
              new TextDisplayBuilder().setContent(
                '## Usage\n' +
                '> `!muteall 10m`\n' +
                '> `!timeoutall 1h`'
              )
            ),
        ],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    // ========================================================
    // DURATION
    // ========================================================

    const duration = parseDuration(args[0]);

    if (!duration) {
      return message.reply({
        components: [
          new ContainerBuilder()
            .addTextDisplayComponents(
              new TextDisplayBuilder().setContent(
                '## Invalid Duration\n' +
                '> Use something like `10m`, `1h`, `1d`, or `1w`.\n' +
                '> Maximum timeout: **28 days**.'
              )
            ),
        ],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    // ========================================================
    // FETCH MEMBERS
    // ========================================================

    let members;

    try {
      members =
        await message.guild.members.fetch();
    } catch {
      return message.reply({
        components: [
          new ContainerBuilder()
            .addTextDisplayComponents(
              new TextDisplayBuilder().setContent(
                '## Unable to Fetch Members\n' +
                '> I could not fetch the server members.\n' +
                '> Please try again.'
              )
            ),
        ],
        flags: MessageFlags.IsComponentsV2,
      });
    }

    // ========================================================
    // CLASSIFY
    // ========================================================

    const manageable = [];
    const alreadyTimedOut = [];
    const targets = [];

    for (const member of members.values()) {
      if (
        member.id ===
        message.client.user.id
      ) {
        continue;
      }

      if (
        member.id ===
        message.guild.ownerId
      ) {
        continue;
      }

      if (
        member.id ===
        message.author.id
      ) {
        continue;
      }

      if (!member.moderatable) {
        continue;
      }

      manageable.push(member);

      if (
        member.communicationDisabledUntilTimestamp
      ) {
        alreadyTimedOut.push(member);
        continue;
      }

      targets.push(member);
    }

    // ========================================================
    // PROGRESS MESSAGE
    // ========================================================

    const total = targets.length;
    const startedAt = Date.now();

    let processed = 0;
    let success = 0;
    let failed = 0;

    const failedMembers = [];

    const progressMessage =
      await message.reply({
        components: [
          buildProgress({
            duration,
            total,
            processed,
            success,
            failed,
            skipped:
              alreadyTimedOut.length,
            startedAt,
          }),
        ],
        flags: MessageFlags.IsComponentsV2,
      });

    // ========================================================
    // THROTTLED PROGRESS UPDATER
    // ========================================================

    let lastProgressUpdate = 0;
    let progressUpdatePromise = null;

    const updateProgress = async (
      force = false
    ) => {
      const now = Date.now();

      if (
        !force &&
        now - lastProgressUpdate <
          PROGRESS_UPDATE_INTERVAL
      ) {
        return;
      }

      if (progressUpdatePromise) {
        return progressUpdatePromise;
      }

      lastProgressUpdate = now;

      progressUpdatePromise =
        progressMessage
          .edit({
            components: [
              buildProgress({
                duration,
                total,
                processed,
                success,
                failed,
                skipped:
                  alreadyTimedOut.length,
                startedAt,
              }),
            ],
            flags:
              MessageFlags.IsComponentsV2,
          })
          .catch(() => {})
          .finally(() => {
            progressUpdatePromise = null;
          });

      return progressUpdatePromise;
    };

    // ========================================================
    // BATCH PROCESSING
    // ========================================================

    for (
      let start = 0;
      start < targets.length;
      start += BATCH_SIZE
    ) {
      const batch = targets.slice(
        start,
        start + BATCH_SIZE
      );

      await Promise.all(
        batch.map(async member => {
          const result =
            await timeoutWithRetry(
              member,
              duration,
              `Mass timeout by ${message.author.tag}`
            );

          if (result.success) {
            success++;
          } else {
            failed++;
            failedMembers.push(member);
          }

          processed++;

          // Try to update live progress.
          await updateProgress(false);
        })
      );

      // Force one update after each batch,
      // but the updater itself prevents overlapping edits.
      await updateProgress(true);

      // Don't wait after the final batch.
      if (
        start + BATCH_SIZE <
        targets.length
      ) {
        await sleep(BATCH_DELAY);
      }
    }

    // ========================================================
    // FINAL PROGRESS
    // ========================================================

    const notManageable =
      members.size -
      manageable.length;

    const finalContainer =
      buildProgress({
        duration,
        total,
        processed,
        success,
        failed,
        skipped:
          alreadyTimedOut.length,
        startedAt,
        finished: true,
      })
        .addSeparatorComponents(
          new SeparatorBuilder()
        )
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            `**Final Summary**\n` +
            `> Processed: **${processed}**\n` +
            `> Timed out: **${success}**\n` +
            `> Already timed out: **${alreadyTimedOut.length}**\n` +
            `> Failed: **${failed}**\n` +
            `> Not manageable: **${notManageable}**`
          )
        );

    // ========================================================
    // FAILED MEMBERS
    // ========================================================

    if (failedMembers.length > 0) {
      const failedList =
        failedMembers
          .slice(0, 25)
          .map(
            member =>
              `> <@${member.id}> — \`${member.id}\``
          )
          .join('\n');

      const extra =
        failedMembers.length > 25
          ? `\n> ...and **${failedMembers.length - 25}** more.`
          : '';

      finalContainer
        .addSeparatorComponents(
          new SeparatorBuilder()
        )
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            `**Failed Members**\n` +
            failedList +
            extra
          )
        );
    }

    // ========================================================
    // FINAL MESSAGE
    // ========================================================

    try {
      await progressMessage.edit({
        components: [
          finalContainer,
        ],
        flags:
          MessageFlags.IsComponentsV2,
      });
    } catch {
      // Ignore final message edit failure.
    }
  },
};