'use strict';
// Server invites for the posts in the .env channels, so staff can see the server each message came from.
// One permanent invite per server, made once and remembered in the GAN data.
// If the message's channel does not allow invites, another text channel in the server is used.
// Every failure is logged with its reason, so it can be fixed.
const { PermissionFlagsBits, ChannelType } = require('discord.js');

function createInvites(client, store, log = console) {
  const cache = new Map();
  for (const r of store.readAll('invites').records) cache.set(r.guildId, r.url);

  const canInvite = channel => {
    const me = channel.guild?.members?.me;
    return Boolean(me && channel.permissionsFor(me)?.has(PermissionFlagsBits.CreateInstantInvite));
  };

  async function forGuild(guildId, channelId) {
    if (!guildId) return null;
    if (cache.has(guildId)) return cache.get(guildId);
    try {
      let channel = await client.channels.fetch(channelId);
      if (channel?.isThread?.()) channel = await client.channels.fetch(channel.parentId);
      if (!channel.createInvite || !canInvite(channel)) {
        const guild = channel.guild;
        await guild.channels.fetch().catch(() => null);
        channel = guild.channels.cache.find(c => c.type === ChannelType.GuildText && canInvite(c)) || null;
        if (!channel) {
          log.error(`GAN invite: no text channel in server ${guildId} lets the bot create an invite. Give the bot Create Invite in one text channel.`);
          return null;
        }
      }
      const invite = await channel.createInvite({ maxAge: 0, maxUses: 0, unique: false, reason: 'GAN server invite' });
      cache.set(guildId, invite.url);
      await store.append('invites', { guildId, url: invite.url, channelId: channel.id, at: new Date().toISOString() });
      return invite.url;
    } catch (error) {
      log.error(`GAN invite failed for server ${guildId}: ${error.message}`);
      return null;
    }
  }

  // The invite stored for a server, or null.
  const current = guildId => cache.get(guildId) || null;

  // Checks that the stored invite still exists. If it was removed, a new one is made. Returns true if it changed.
  async function check(guildId, channelId) {
    const url = cache.get(guildId);
    if (!url) return false;
    try {
      await client.fetchInvite(url.split('/').pop());
      return false;
    } catch (error) {
      cache.delete(guildId);
      const fresh = await forGuild(guildId, channelId);
      return Boolean(fresh && fresh !== url);
    }
  }

  return { forGuild, current, check };
}

module.exports = { createInvites };
