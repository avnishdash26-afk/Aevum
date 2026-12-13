'use strict';
// The admin channel: every GAN message and event, with all the information we hold.
// The original message is posted once and never changed. Edits, deletions, refusals and decisions are posted under it.
const { colorFor, text, splitText, stamp, timeOf, row } = require('../../utils/gan/containers');

// Shows the newer name, or server name, only when it differs from the one at the time of the message.
const nowName = (p) => {
  const c = p.current;
  if (!c || !c.username) return '';
  const same = c.username === p.authorName && (c.display || null) === (p.displayName || null);
  return same ? '' : ` · now ${c.username}${c.display ? ` (display: ${c.display})` : ''}`;
};
const nowServer = (p) => (p.current && p.current.guildName && p.current.guildName !== p.guildName ? ` · server now ${p.current.guildName}` : '');

// The bar colour of an anonymous ID, written as a hex code such as #DD743C.
const hexOf = anonId => `#${colorFor(anonId).toString(16).padStart(6, '0').toUpperCase()}`;

const sep = () => ({ type: 14, divider: true, spacing: 1 });
const box = (color, blocks) => ({ type: 17, accent_color: color, components: blocks });

// The first post for a message: who sent it, where, when, the filter result, the reply, and the sender's history.
function original(p) {
  const name = p.displayName && p.displayName !== p.authorName ? ` (display: ${p.displayName})` : '';
  // The header is a section, so the user's avatar sits as a small thumbnail on its right.
  const header = [
    text(`**${p.anonId}** · message #${p.seq} · colour ${hexOf(p.anonId)}`),
    text(`-# Real account \`${p.discordId}\` · ${p.authorName || 'name not available'}${name}${nowName(p)}`),
    text(`-# Account created ${p.accountCreated} (${p.accountAgeDays} days ago) · Joined GAN ${p.joinedAt || 'unknown'} · Rules accepted ${p.acceptedAt || 'not yet'}`)
  ];
  const blocks = [];
  if (p.avatarUrl) blocks.push({ type: 9, components: header, accessory: { type: 11, media: { url: p.avatarUrl } } });
  else blocks.push(...header);
  blocks.push(text(`-# Server ${p.guildName || 'unknown'} (\`${p.guildId}\`) · Channel ${p.channelName || 'unknown'} (\`${p.channelId}\`)${nowServer(p)}`));
  if (p.messageId) blocks.push(text(`-# Real message ID \`${p.messageId}\``));
  const invite = (p.current && p.current.inviteUrl) || p.inviteUrl;
  if (invite) blocks.push(text(`**Server invite:** ${invite}`));
  blocks.push(text(`-# Sent ${stamp(p.at, p.unix)}`));
  if (p.profile) {
    const pr = p.profile;
    const seen = iso => (iso ? timeOf(iso) : 'unknown');
    blocks.push(sep());
    blocks.push(text(`**Anonymous profile**\n• ID ${p.anonId} · colour ${hexOf(p.anonId)}\n• Registered ${p.joinedAt || 'unknown'} · rules accepted ${p.acceptedAt || 'not yet'}\n• Messages sent ${pr.messagesSent} · refused ${pr.refused} · held ${pr.held} · edits ${pr.edits} · deletes ${pr.deletes}\n• Servers used ${pr.serverCount} (${pr.serverIds.map(id => `\`${id}\``).join(', ') || 'none'}) · channels used ${pr.channelCount}\n• First seen ${seen(pr.firstSeen)} · last seen ${seen(pr.lastSeen)}`));
    blocks.push(text(`**Discord profile**\n• Username ${p.authorName || 'not available'} · display name ${p.displayName || 'none'}\n• Account created ${p.accountCreated} (${p.accountAgeDays} days ago)\n• Joined this server ${seen(p.memberJoinedAt)} · roles here ${p.roleCount ?? 'unknown'}`));
    blocks.push(text(`**Moderation record**\n• Warnings ${pr.warnings} · mutes ${pr.mutes} · bans ${pr.bans} · reports against ${p.reportCount ?? 0} · reports filed ${pr.reportsFiled}`));
  }
  if (p.jumpUrl) blocks.push(text(`[Jump to the original message](${p.jumpUrl})`));
  blocks.push(text(`-# Status: ${p.statusLine || 'no active punishment'} · Reports against sender: ${p.reportCount ?? 0} · Punishments on record: ${p.punishmentCount ?? 0}`));
  if (p.filter) {
    const reasons = p.filter.reasons.length ? `\n${p.filter.reasons.map(r => `• ${r}`).join('\n')}` : '';
    blocks.push(text(`**Filter:** ${p.filter.decision}, score ${p.filter.score}${reasons}`));
  }
  if (p.replyTo) {
    blocks.push(text(`**Reply to** message #${p.replyTo.seq} by ${p.replyTo.anonId} (real \`${p.replyTo.discordId}\`)\n> ${String(p.replyTo.text || '').slice(0, 200)}`));
  }
  blocks.push(sep());
  for (const part of splitText(p.text)) blocks.push(text(part));
  blocks.push(sep());
  blocks.push(text(`-# Message #${p.seq} · ${stamp(p.at, p.unix)}`));
  // Buttons that show the history of the username, the display name and the server name.
  blocks.push(row([
    { style: 2, label: 'Username history', customId: `gan:hist:${p.seq}:username` },
    { style: 2, label: 'Display name history', customId: `gan:hist:${p.seq}:display` },
    { style: 2, label: 'Server name history', customId: `gan:hist:${p.seq}:server` }
  ]));
  return box(colorFor(p.anonId), blocks);
}

// A later post under the original: an edit, a deletion, a refusal, or a decision on a held message.
function note(p) {
  const blocks = [text(`**${p.title}** · ${p.anonId} · colour ${hexOf(p.anonId)}`)];
  for (const line of p.lines || []) blocks.push(text(`-# ${line}`));
  if (p.inviteUrl) blocks.push(text(`-# Server invite: ${p.inviteUrl}`));
  if (p.body) {
    blocks.push(sep());
    for (const part of splitText(p.body)) blocks.push(text(part));
  }
  if (p.footer) {
    blocks.push(sep());
    blocks.push(text(`-# ${p.footer}`));
  }
  return box(colorFor(p.anonId), blocks);
}

module.exports = { original, note };
