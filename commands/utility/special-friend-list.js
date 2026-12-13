'use strict';
const { sendError } = require('../../systems/premiumManager');
const config = require('../../config');
const store = require('../../systems/premiumStore');
const premium = require('../../systems/premiumManager');
module.exports = {
  name: 'special-friend-list',
  async execute(message, args, client) {
    if (!config.ownerId || message.author.id !== String(config.ownerId)) return;
    const state = await store.load();
    const friends = Object.values(state.specialFriends).filter(sf => sf.active);
    if (!friends.length) {
      const sent = await message.author.send('There are currently no active Special Friends.').then(() => true, () => false);
      return message.reply(sent ? 'The Special Friend list was sent privately.' : 'I could not DM you. No list was posted publicly; enable DMs and try again.');
    }
    const lines = ['**Special Friend List**'];
    for (const sf of friends) {
      const user = await premium.getUser(client, sf.userId);
      lines.push('', '**' + (user?.tag || user?.username || 'Unknown user') + '** — ' + sf.userId);
      lines.push('Status: Active | Added: <t:' + Math.floor(sf.addedAt / 1000) + ':F>');
      lines.push('Current code: **' + sf.code + '**');
      const guildLines = Object.values(state.premiums).filter(rec => rec.activatorId === sf.userId && premium.activeRecord(rec)).map(rec => {
        const guild = client.guilds.cache.get(rec.guildId);
        const expiry = rec.permanent ? 'Permanent' : premium.formatRemaining(rec.expiresAt - Date.now());
        return '• ' + (guild?.name || 'Unknown server') + ' (' + rec.guildId + ') — ' + expiry;
      });
      lines.push('Active Premium servers:');
      lines.push(...(guildLines.length ? guildLines : ['• None']));
    }
    const chunks = []; let current = '';
    for (const line of lines) {
      if (current.length + line.length + 1 > 1800) { if (current) chunks.push(current); current = ''; }
      current += (current ? '\n' : '') + line;
    }
    if (current) chunks.push(current);
    try {
      for (const chunk of chunks) await message.author.send({ content: chunk, allowedMentions: { parse: [] } });
      return message.reply('The Special Friend list was sent to your DMs only.');
    } catch {
      return sendError(message, 'I could not DM the list. No list or code was posted publicly; please enable DMs and try again.');
    }
  }
};
