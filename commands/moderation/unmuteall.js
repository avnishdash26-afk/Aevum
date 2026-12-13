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
  const filled = Math.round(
    percentage * size
  );

  return (
    '█'.repeat(filled) +
    '░'.repeat(size - filled)
  );
}

// ============================================================
// SLEEP
// ============================================================

function sleep(ms) {
  return new Promise(resolve =>
    setTimeout(resolve, ms)
  );
}

// ============================================================
// API OPERATION WITH RATE-LIMIT RETRIES
// ============================================================

async function untimeoutWithRetry(
  member,
  reason
) {
  for (
    let attempt = 0;
    attempt <= MAX_API_RETRIES;
    attempt++
  ) {
    try {
      await member.timeout(
        null,
        reason
      );

      return {
        success: true,
      };
    } catch (error) {
      const isRateLimit =
        error?.status === 429 ||
        error?.code === 429 ||
        Number.isFinite(
          error?.retryAfter
        );

      if (
        !isRateLimit ||
        attempt >= MAX_API_RETRIES
      ) {
        return {
          success: false,
          error,
        };
      }

      const retryAfter =
        Number.isFinite(
          error?.retryAfter
        )
          ? error.retryAfter
          : RETRY_BASE_DELAY *
            Math.pow(2, attempt);

      await sleep(
        Math.max(
          250,
          retryAfter
        )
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
        Math.floor(
          (processed / total) * 100
        )
      )
    : 100;

  const elapsed =
    Date.now() - startedAt;

  const speed =
    elapsed > 0
      ? processed /
        (elapsed / 1000)
      : 0;

  const remaining =
    Math.max(
      total - processed,
      0
    );

  const eta =
    speed > 0
      ? (remaining / speed) *
        1000
      : 0;

  const title = finished
    ? '## Unmute All • Complete'
    : '## Unmute All • In Progress';

  const etaText = finished
    ? 'Complete'
    : processed === 0
      ? 'Calculating...'
      : formatDuration(eta);

  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        title
      )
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
        `> Successfully unmuted: **${success}**\n` +
        `> Failed: **${failed}**\n` +
        `> Skipped: **${skipped}**\n` +
        `> Speed: **${formatSpeed(speed)}**\n` +
        `> Elapsed: **${formatDuration(elapsed)}**\n` +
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
        `> Batch delay: **${BATCH_DELAY}ms**`
      )
    );
}

// ============================================================
// COMMAND
// ============================================================

module.exports = {
  name: 'unmuteall',

  aliases: [
    'untimeoutall',
    'rtimeoutall',
  ],

  async execute(message) {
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
        flags:
          MessageFlags.IsComponentsV2,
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
        flags:
          MessageFlags.IsComponentsV2,
      });
    }

    // ========================================================
    // CLASSIFY
    // ========================================================

    const manageable = [];
    const alreadyUnmuted = [];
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
        !member.communicationDisabledUntilTimestamp
      ) {
        alreadyUnmuted.push(member);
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
            total,
            processed,
            success,
            failed,
            skipped:
              alreadyUnmuted.length,
            startedAt,
          }),
        ],
        flags:
          MessageFlags.IsComponentsV2,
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
                total,
                processed,
                success,
                failed,
                skipped:
                  alreadyUnmuted.length,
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
            await untimeoutWithRetry(
              member,
              `Mass untimeout by ${message.author.tag}`
            );

          if (result.success) {
            success++;
          } else {
            failed++;
            failedMembers.push(member);
          }

          processed++;

          await updateProgress(false);
        })
      );

      await updateProgress(true);

      if (
        start + BATCH_SIZE <
        targets.length
      ) {
        await sleep(BATCH_DELAY);
      }
    }

    // ========================================================
    // FINAL RESULT
    // ========================================================

    const notManageable =
      members.size -
      manageable.length;

    const finalContainer =
      buildProgress({
        total,
        processed,
        success,
        failed,
        skipped:
          alreadyUnmuted.length,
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
            `> Unmuted: **${success}**\n` +
            `> Already unmuted: **${alreadyUnmuted.length}**\n` +
            `> Failed: **${failed}**\n` +
            `> Not manageable: **${notManageable}**`
          )
        );

    // ========================================================
    // FAILED MEMBERS
    // ========================================================

    if (
      failedMembers.length > 0
    ) {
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