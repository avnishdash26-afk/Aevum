'use strict';
// Channel settings. The four channels come from .env. The GAN channel for each server is kept in config.json.
const path = require('path');
const { readJson, writeJsonAtomic } = require('./storage');

const ENV_CHANNELS = {
  report: 'GAN_REPORT_CHANNEL_ID',
  registration: 'GAN_REGISTRATION_CHANNEL_ID',
  review: 'GAN_REVIEW_CHANNEL_ID',
  admin: 'GAN_ADMIN_CHANNEL_ID'
};
const SNOWFLAKE = /^\d{17,20}$/;

// Checks the four .env channels. Returns which ones are valid and what is wrong.
function loadEnvChannels(env = process.env) {
  const channels = {};
  const problems = [];
  for (const [key, name] of Object.entries(ENV_CHANNELS)) {
    const value = String(env[name] || '').trim();
    if (SNOWFLAKE.test(value)) channels[key] = value;
    else problems.push(`${name} is missing or is not a channel ID`);
  }
  // Optional: where avatar changes are logged. GAN works without it.
  const avatar = String(env.GAN_AVATAR_CHANNEL_ID || '').trim();
  if (SNOWFLAKE.test(avatar)) channels.avatar = avatar;
  return { ok: problems.length === 0, channels, problems };
}

function createServerConfig(dir) {
  const file = path.join(dir, 'config.json');
  const all = () => readJson(file, {});
  return {
    getServers: () => all(),
    getChannel: guildId => all()[guildId] || null,
    async setServerChannel(guildId, channelId) {
      const data = all();
      data[guildId] = channelId;
      await writeJsonAtomic(file, data);
    },
    async removeServer(guildId) {
      const data = all();
      delete data[guildId];
      await writeJsonAtomic(file, data);
    }
  };
}

module.exports = { loadEnvChannels, createServerConfig, ENV_CHANNELS };
