'use strict';
// Settings for worldchat, read from .env. The staff log channel is optional.
const SNOWFLAKE = /^\d{17,20}$/;

function loadWorldchatConfig(env = process.env) {
  const adminChannelId = String(env.WORLDCHAT_ADMIN_CHANNEL_ID || '').trim();
  return {
    adminChannelId: SNOWFLAKE.test(adminChannelId) ? adminChannelId : null
  };
}

const ACCOUNT_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;

module.exports = { loadWorldchatConfig, ACCOUNT_MIN_AGE_MS };
