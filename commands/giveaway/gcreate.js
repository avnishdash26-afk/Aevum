const ms = require('ms');
const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');

const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { createGiveaway } = require('../../systems/giveawayManager');

function extractRoleId(token) {
  if (!token) return null;

  const mentionMatch = token.match(/^<@&(\d+)>$/);
  if (mentionMatch) return mentionMatch[1];

  if (/^\d{15,20}$/.test(token)) return token;

  return null;
}

// Parses --flag style requirements/config options.
// Everything else is treated as the prize text.
function parseFlags(tokens) {
  const requirements = [];
  let bypassRoleId = null;
  let winnerRoleId = null;
  const prizeTokens = [];

  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i];

    if (token === '--role') {
      const roleId = extractRoleId(tokens[i + 1]);

      if (roleId) {
        requirements.push({
          type: 'role',
          roleId,
        });
      }

      i += 2;
    }

    else if (token === '--messages') {
      const value = parseInt(tokens[i + 1], 10);

      if (!isNaN(value)) {
        requirements.push({
          type: 'messages',
          value,
        });
      }

      i += 2;
    }

    else if (token === '--boost') {
      requirements.push({
        type: 'boost',
      });

      i += 1;
    }

    else if (token === '--accountage') {
      const days = parseInt(tokens[i + 1], 10);

      if (!isNaN(days)) {
        requirements.push({
          type: 'accountAge',
          days,
        });
      }

      i += 2;
    }

    else if (token === '--joinage') {
      const days = parseInt(tokens[i + 1], 10);

      if (!isNaN(days)) {
        requirements.push({
          type: 'serverJoinAge',
          days,
        });
      }

      i += 2;
    }

    else if (token === '--bypass') {
      bypassRoleId = extractRoleId(tokens[i + 1]);
      i += 2;
    }

    else if (token === '--winnerrole') {
      winnerRoleId = extractRoleId(tokens[i + 1]);
      i += 2;
    }

    else {
      prizeTokens.push(token);
      i += 1;
    }
  }

  return {
    requirements,
    bypassRoleId,
    winnerRoleId,
    prize: prizeTokens.join(' '),
  };
}

function requirementsText(requirements) {
  if (!requirements || requirements.length === 0) {
    return 'None';
  }

  return requirements
    .map(r => {
      if (r.type === 'role') {
        return `<@&${r.roleId}>`;
      }

      if (r.type === 'messages') {
        return `${r.value}+ messages`;
      }

      if (r.type === 'boost') {
        return 'Must be boosting';
      }

      if (r.type === 'accountAge') {
        return `Account age ${r.days}+ days`;
      }

      if (r.type === 'serverJoinAge') {
        return `In server ${r.days}+ days`;
      }

      return null;
    })
    .filter(Boolean)
    .join(', ');
}

// Error card: uses the bot's cross emoji (EMOJIS.cross), so the line shows properly
function createErrorComponents(message) {
  return new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `- ${EMOJIS.cross} **Giveaway Error**\n` +
        `> ${message}`
      )
    );
}

function createUsageComponents() {
  return new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        '- **Giveaway Command Usage**'
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        '**Basic Usage:**\n' +
        '> `!gcreate <duration> <winners> <prize>`'
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        '**Requirements:**\n' +
        '> `--role @role` - Require a role\n' +
        '> `--messages N` - Require N+ messages\n' +
        '> `--boost` - Require server boosting\n' +
        '> `--accountage Nd` - Require account age\n' +
        '> `--joinage Nd` - Require server membership age'
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        '**Special Options:**\n' +
        '> `--bypass @role` - Allow this role to bypass requirements\n' +
        '> `--winnerrole @role` - Give winners this role'
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        '**Example:**\n' +
        '> `!gcreate 1h 2 Nitro --role @Member --messages 50`'
      )
    );
}

module.exports = {
  name: 'gcreate',
  aliases: ['gstart'],

  async execute(message, args) {
    // No arguments / incomplete command
    if (args.length < 3) {
      const container = createUsageComponents();

      await message.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });

      return;
    }

    // Duration
    const durationMs = ms(args[0]);

    if (!durationMs || durationMs <= 0) {
      const container = createErrorComponents(
        'Invalid duration. Try something like `1h`, `30m`, or `2d`.'
      );

      await message.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });

      return;
    }

    // Winner count
    const winnerCount = parseInt(args[1], 10);

    if (isNaN(winnerCount) || winnerCount < 1) {
      const container = createErrorComponents(
        'Winner count must be a positive number.'
      );

      await message.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });

      return;
    }

    // Parse prize + flags
    const {
      requirements,
      bypassRoleId,
      winnerRoleId,
      prize,
    } = parseFlags(args.slice(2));

    // Missing prize
    if (!prize) {
      const container = createErrorComponents(
        'You need to specify a prize.'
      );

      await message.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });

      return;
    }

    const endsAt = Date.now() + durationMs;

    // Giveaway Components V2 message
    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)

      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- ${EMOJIS.giveaway} **${prize}**\n` +
          `> Ends: <t:${Math.floor(endsAt / 1000)}:R>\n` +
          `> Winners: **${winnerCount}**\n` +
          `> Host: ${message.author}`
        )
      )

      .addSeparatorComponents(
        new SeparatorBuilder()
      )

      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- **Requirements**\n` +
          `> ${requirementsText(requirements)}`
        )
      )

      .addSeparatorComponents(
        new SeparatorBuilder()
      )

      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          '- **Entries:** 0'
        )
      )

      .addSeparatorComponents(
        new SeparatorBuilder()
      )

      // The emoji is set on the button itself. Buttons do not render emoji written inside the label text.
      .addActionRowComponents(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('giveaway_enter')
            .setLabel('Enter')
            .setEmoji({ id: '1423448510585376808', name: 'giveaway', animated: true })
            .setStyle(ButtonStyle.Primary)
        )
      );

    const sentMessage = await message.channel.send({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
    });

    // Save giveaway
    createGiveaway({
      messageId: sentMessage.id,
      channelId: message.channel.id,
      guildId: message.guild.id,
      prize,
      winnerCount,
      hostId: message.author.id,
      endsAt,
      createdAt: Date.now(),
      requirements,
      bypassRoleId,
      winnerRoleId,
      entries: [],
      ended: false,
      winners: [],
    });

    // Delete command message
    await message.delete().catch(() => {});
  },
};
