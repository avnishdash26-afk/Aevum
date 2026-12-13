const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
} = require('@discordjs/voice');
const play = require('play-dl');
const fetch = require('node-fetch');
const spotifyUrlInfo = require('spotify-url-info')(fetch);

// YouTube has been aggressively blocking datacenter/VPS IPs with
// "Sign in to confirm you're not a bot" — authenticating with a real
// browser session cookie gets past this. See .env's YOUTUBE_COOKIE.
if (process.env.YOUTUBE_COOKIE) {
  play.setToken({ youtube: { cookie: process.env.YOUTUBE_COOKIE } }).catch(error => {
    console.error('❌ Failed to set YouTube cookie for play-dl:', error.message);
  });
} else {
  console.warn('⚠️ YOUTUBE_COOKIE not set in .env — YouTube may block playback with "Sign in to confirm you\'re not a bot".');
}

// guildId -> { connection, player, tracks: [], playing, current, voiceChannel, textChannel, idleTimer }
const guildQueues = new Map();

const IDLE_DISCONNECT_MS = 5 * 60 * 1000; // 5 minutes of no music before auto-leaving

function getQueue(guildId) {
  return guildQueues.get(guildId) || null;
}

function ensureQueue(guildId, voiceChannel, textChannel) {
  let queue = guildQueues.get(guildId);
  if (queue) return queue;

  const player = createAudioPlayer();

  queue = {
    connection: null,
    player,
    tracks: [],
    playing: false,
    current: null,
    voiceChannel,
    textChannel,
    idleTimer: null,
  };

  guildQueues.set(guildId, queue);

  player.on(AudioPlayerStatus.Idle, () => {
    playNext(guildId);
  });

  player.on('error', error => {
    console.error(`❌ Audio player error in guild ${guildId}:`, error.message);
    playNext(guildId); // skip the broken track rather than killing the whole queue
  });

  return queue;
}

async function connectToVoice(guildId, voiceChannel) {
  const queue = ensureQueue(guildId, voiceChannel, null);

  if (!queue.connection) {
    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: false,
    });

    await entersState(connection, VoiceConnectionStatus.Ready, 15000);
    connection.subscribe(queue.player);
    queue.connection = connection;

    connection.on(VoiceConnectionStatus.Disconnected, () => {
      guildQueues.delete(guildId);
    });
  }

  return queue;
}

function isUrl(input) {
  return /^https?:\/\//i.test(input);
}

async function toTrack(searchResult) {
  return {
    title: searchResult.title,
    url: searchResult.url,
    duration: searchResult.durationRaw || 'Unknown',
    thumbnail: searchResult.thumbnails?.[0]?.url || null,
  };
}

// Resolves plain search text, a YouTube video/playlist link, or a Spotify track/playlist link
// into one or more track objects ready to queue.
async function resolveInput(input) {
  // Spotify track or playlist — Spotify has no streamable audio API, so we
  // pull the metadata then find the matching audio on YouTube instead.
  if (input.includes('open.spotify.com')) {
    const data = await spotifyUrlInfo.getData(input);

    if (data.type === 'track') {
      const query = `${data.name} ${data.artists?.[0]?.name || ''}`.trim();
      const results = await play.search(query, { limit: 1 });
      if (!results.length) return [];
      return [await toTrack(results[0])];
    }

    if (data.type === 'playlist' || data.type === 'album') {
      const items = data.trackList || data.tracks || [];
      const tracks = [];
      for (const item of items.slice(0, 50)) {
        const query = `${item.title || item.name || ''} ${item.subtitle || ''}`.trim();
        if (!query) continue;
        const results = await play.search(query, { limit: 1 });
        if (results.length) tracks.push(await toTrack(results[0]));
      }
      return tracks;
    }

    return [];
  }

  // YouTube playlist link
  if (isUrl(input) && input.includes('list=')) {
    const playlist = await play.playlist_info(input, { incomplete: true });
    const videos = await playlist.all_videos();
    return Promise.all(videos.map(toTrack));
  }

  // Direct YouTube video link
  if (isUrl(input)) {
    const info = await play.video_basic_info(input);
    return [await toTrack(info.video_details)];
  }

  // Plain text search
  const results = await play.search(input, { limit: 1 });
  if (!results.length) return [];
  return [await toTrack(results[0])];
}

// Adds tracks to the queue, returns the queue length *before* this addition (for "position #N" replies)
function addTracks(guildId, tracks, requester) {
  const queue = guildQueues.get(guildId);
  const positionBefore = queue.tracks.length;
  const withRequester = tracks.map(t => ({ ...t, requester }));
  queue.tracks.push(...withRequester);
  return positionBefore;
}

async function playNext(guildId) {
  const queue = guildQueues.get(guildId);
  if (!queue) return;

  if (queue.idleTimer) {
    clearTimeout(queue.idleTimer);
    queue.idleTimer = null;
  }

  const nextTrack = queue.tracks.shift();

  if (!nextTrack) {
    queue.playing = false;
    queue.current = null;

    // No 24/7 mode yet — auto-leave after a grace period of silence
    queue.idleTimer = setTimeout(() => {
      if (queue.connection) queue.connection.destroy();
      guildQueues.delete(guildId);
    }, IDLE_DISCONNECT_MS);

    return;
  }

  try {
    const stream = await play.stream(nextTrack.url);
    const resource = createAudioResource(stream.stream, { inputType: stream.type });
    queue.player.play(resource);
    queue.playing = true;
    queue.current = nextTrack;
  } catch (error) {
    console.error(`❌ Failed to stream track "${nextTrack.title}":`, error.message);
    playNext(guildId); // skip to the next track instead of dying
  }
}

function pauseQueue(guildId) {
  const queue = guildQueues.get(guildId);
  if (!queue) return false;
  return queue.player.pause();
}

function resumeQueue(guildId) {
  const queue = guildQueues.get(guildId);
  if (!queue) return false;
  return queue.player.unpause();
}

function skipTrack(guildId) {
  const queue = guildQueues.get(guildId);
  if (!queue) return false;
  queue.player.stop(); // triggers Idle -> playNext automatically
  return true;
}

function stopQueue(guildId) {
  const queue = guildQueues.get(guildId);
  if (!queue) return false;
  queue.tracks = [];
  queue.player.stop();
  if (queue.connection) queue.connection.destroy();
  guildQueues.delete(guildId);
  return true;
}

module.exports = {
  getQueue,
  ensureQueue,
  connectToVoice,
  resolveInput,
  addTracks,
  playNext,
  pauseQueue,
  resumeQueue,
  skipTrack,
  stopQueue,
};
