const { ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');

const RESPONSES = {
  positive: {
    color: 0x57F287,
    lines: [
      'Absolutely, yes.',
      'Without a doubt.',
      'Yes — and sooner than you think.',
      'The signs point to yes.',
      'It is certain.',
      'You can count on it.',
      'Yes, definitely.',
      'As I see it, yes.',
      'Most likely.',
      'Outlook good.',
      'Yes, and it will go better than expected.',
      'The stars are aligned in your favor.',
    ],
  },
  negative: {
    color: 0xED4245,
    lines: [
      'No.',
      'Absolutely not.',
      "Don't count on it.",
      'My sources say no.',
      'Outlook not so good.',
      'Very doubtful.',
      "I wouldn't bet on it.",
      'The odds are against you.',
      'No — and I mean it this time.',
      'That is not going to happen.',
      "It's a hard no.",
      'Unlikely, to say the least.',
    ],
  },
  neutral: {
    color: 0x99AAB5,
    lines: [
      'Ask again later.',
      'Cannot predict now.',
      "It's uncertain.",
      'The answer is unclear right now.',
      'Better not tell you now.',
      'Focus and ask again.',
      "I'm sensing mixed signals.",
      'That depends on factors I cannot see.',
      'Time will tell.',
      'Somewhere between yes and no.',
    ],
  },
  uncertain: {
    color: 0xFEE75C,
    lines: [
      'Reply hazy, try again.',
      "I have a feeling, but I'm not sure.",
      "Even I don't know that one.",
      'The universe is shrugging at this question.',
      "That's above my pay grade.",
      'Could go either way, honestly.',
      "I'll need more context for that one.",
      'Flip a coin, this one is close.',
    ],
  },
};

function rollAnswer() {
  const categories = Object.keys(RESPONSES);
  const category = categories[Math.floor(Math.random() * categories.length)];
  const { color, lines } = RESPONSES[category];
  const line = lines[Math.floor(Math.random() * lines.length)];
  return { color, line };
}

function buildContainer(question, disabled = false) {
  const { color, line } = rollAnswer();

  const container = new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`- **Question**\n> ${question}`)
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`- **The 8-Ball says...**\n> ${line}`)
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('8ball_again')
          .setLabel('Ask Again')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled)
      )
    );

  return container;
}

module.exports = {
  name: '8ball',
  aliases: [],
  async execute(message, args) {
    const question = args.join(' ');
    if (!question) {
      await message.reply('You need to ask a question. Usage: `!8ball <question>`');
      return;
    }

    const sentMessage = await message.reply({
      components: [buildContainer(question)],
      flags: MessageFlags.IsComponentsV2,
    });

    const collector = sentMessage.createMessageComponentCollector({ time: 60000 });

    collector.on('collect', async interaction => {
      if (interaction.user.id !== message.author.id) {
        await interaction.reply({ content: 'Only the person who asked can re-roll this.', ephemeral: true });
        return;
      }

      await interaction.update({
        components: [buildContainer(question)],
        flags: MessageFlags.IsComponentsV2,
      });
    });

    collector.on('end', async () => {
      await sentMessage.edit({
        components: [buildContainer(question, true)],
        flags: MessageFlags.IsComponentsV2,
      }).catch(() => {});
    });
  },
};
