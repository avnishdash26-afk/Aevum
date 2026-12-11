const {
  ContainerBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const config = require('../../config');
const {
  ensureQueue,
  connectToVoice,
  resolveInput,
  addTracks,
  playNext,
  getQueue,
  pauseQueue,
  resumeQueue,
  skipTrack,
  stopQueue,
} = require('../../systems/musicManager');

function controlRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('music_pause').setLabel('Pause').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music_resume').setLabel('Resume').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music_skip').setLabel('Skip').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music_stop').setLabel('Stop').setStyle(ButtonStyle.Danger),
  );
}

module.exports = {
  name: 'play',
  aliases: ['p'],
  async execute(message, args) {
    const voiceChannel = message.member.voice.channel;
    if (!voiceChannel) {
      await message.reply('You need to be in a voice channel to play music.');
      return;
    }

    const permissions = voiceChannel.permissionsFor(message.client.user);
    if (!permissions.has('Connect') || !permissions.has('Speak')) {
      await message.reply('I need **Connect** and **Speak** permissions in that voice channel.');
      return;
    }

    const input = args.join(' ');
    if (!input) {
      await message.reply('Give me a song name, YouTube link, or Spotify link to play.');
      return;
    }

    const loadingMessage = await message.reply('🔎 Searching...');

    let tracks;
    try {
      tracks = await resolveInput(input);
    } catch (error) {
      console.error('❌ Failed to resolve music input:', error.message);
      await loadingMessage.edit('❌ Failed to find or load that track.');
      return;
    }

    if (!tracks || tracks.length === 0) {
      await loadingMessage.edit('❌ No results found.');
      return;
    }

    await connectToVoice(message.guild.id, voiceChannel);
    const queue = ensureQueue(message.guild.id, voiceChannel, message.channel);

    const wasEmpty = queue.tracks.length === 0 && !queue.playing;
    const positionBefore = addTracks(message.guild.id, tracks, message.author);

    if (wasEmpty) {
      await playNext(message.guild.id);
    }

    const first = tracks[0];
    const isPlaylist = tracks.length > 1;

    let headerText;
    if (wasEmpty) {
      headerText =
        `- **Now Playing**\n` +
        `> ${first.title}\n` +
        `> Duration: ${first.duration} • Requested by ${message.author}`;
    } else if (isPlaylist) {
      headerText =
        `- **Queued ${tracks.length} Tracks**\n` +
        `> Starting with: ${first.title}\n` +
        `> Position: #${positionBefore + 1}`;
    } else {
      headerText =
        `- **Added to Queue**\n` +
        `> ${first.title}\n` +
        `> Position: #${positionBefore + 1} • Duration: ${first.duration}`;
    }

    const headerSection = new SectionBuilder().addTextDisplayComponents(
      new TextDisplayBuilder().setContent(headerText)
    );

    if (first.thumbnail) {
      headerSection.setThumbnailAccessory(new ThumbnailBuilder().setURL(first.thumbnail));
    }

    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addSectionComponents(headerSection);

    if (wasEmpty) {
      container.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(controlRow());
    }

    await loadingMessage.edit({
      content: null,
      embeds: [],
      components: [container],
      flags: MessageFlags.IsComponentsV2,
    });

    if (!wasEmpty) return; // only the "Now Playing" message gets control buttons

    const collector = loadingMessage.createMessageComponentCollector({ time: 3600000 });

    collector.on('collect', async interaction => {
      const activeQueue = getQueue(message.guild.id);
      if (!activeQueue) {
        await interaction.reply({ content: 'No active queue.', ephemeral: true });
        return;
      }

      if (interaction.customId === 'music_pause') {
        pauseQueue(message.guild.id);
        await interaction.reply({ content: '⏸️ Paused.', ephemeral: true });
      } else if (interaction.customId === 'music_resume') {
        resumeQueue(message.guild.id);
        await interaction.reply({ content: '▶️ Resumed.', ephemeral: true });
      } else if (interaction.customId === 'music_skip') {
        skipTrack(message.guild.id);
        await interaction.reply({ content: '⏭️ Skipped.', ephemeral: true });
      } else if (interaction.customId === 'music_stop') {
        stopQueue(message.guild.id);
        await interaction.reply({ content: '⏹️ Stopped and disconnected.', ephemeral: true });
        collector.stop();
      }
    });
  },
};
