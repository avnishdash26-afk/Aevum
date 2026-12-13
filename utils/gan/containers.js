'use strict';
// Components V2 layouts for GAN. Each GAN message is one coloured container with text blocks, separators and buttons.
// The layouts are plain data, so they can be tested without Discord.
const TEXT_LIMIT = 3500;
const ACCENT = { relay: 0x5865F2, report: 0xED4245, review: 0xFEE75C, registration: 0x57F287, rules: 0x5865F2, appeal: 0x5865F2 };

const text = content => ({ type: 10, content });
const separator = () => ({ type: 14, divider: true, spacing: 1 });
const container = (accent, components) => ({ type: 17, accent_color: accent, components });
const row = buttons => ({
  type: 1,
  components: buttons.map(b => ({ type: 2, style: b.style, label: b.label, custom_id: b.customId }))
});

// Splits long text at a line break or space when possible, so words aren't cut in half.
function splitText(body, limit = TEXT_LIMIT) {
  const parts = [];
  let rest = String(body);
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n', limit);
    if (cut < limit / 2) cut = rest.lastIndexOf(' ', limit);
    if (cut < limit / 2) cut = limit;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\s+/, '');
  }
  parts.push(rest);
  return parts;
}

// Each anonymous ID gets its own colour, so users are easy to tell apart. The same ID always has the same colour.
// The number in the ID is spread around the colour wheel with the golden angle, so neighbouring numbers look different.
function hslToInt(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = v => Math.round((v + m) * 255);
  return (to(r) << 16) | (to(g) << 8) | to(b);
}

function colorFor(anonId) {
  const n = Number(String(anonId).split('-')[1]) || 0;
  const hue = (n * 137.508) % 360;
  return hslToInt(hue, 0.7, 0.55);
}

// A timestamp that Discord shows in each reader's own time zone, in its own format.
function timeOf(iso) {
  const unix = Math.floor(Date.parse(iso) / 1000);
  return Number.isFinite(unix) ? `<t:${unix}:f>` : 'time unknown';
}

// One relayed GAN message. A full post has the name and the quote link with the picture on the right, a divider,
// the text and a footer. A short follow-up (same person, within 7 minutes, same reply) is one line: the text and the number.
function messageContainer({ anonId, seq, text: body, replyQuote = null, at, extra = null, thumb = null, compact = false }) {
  if (compact) {
    const parts = splitText(body);
    parts[parts.length - 1] = `${parts[parts.length - 1]} · #${seq}`;
    return container(colorFor(anonId), parts.map(part => text(part)));
  }
  const blocks = [];
  const header = [text(`**${anonId}**`)];
  if (replyQuote) header.push(text(`> -# ${replyQuote}`));
  if (thumb) blocks.push({ type: 9, components: header, accessory: { type: 11, media: { url: `attachment://${thumb}` } } });
  else blocks.push(...header);
  blocks.push(separator());
  if (extra) blocks.push(text(`-# ${extra}`));
  for (const part of splitText(body)) blocks.push(text(part));
  blocks.push(separator());
  blocks.push(text(`-# Message #${seq} · ${timeOf(at)}`));
  return container(colorFor(anonId), blocks);
}

// The report posted in the report channel. `rows` holds the decision buttons, if the report is still open.
function reportContainer(rep, rows = []) {
  return container(ACCENT.report, [
    text(`**GAN report ${rep.id}**`),
    text(`**Reporter:** real account \`${rep.reporterDiscordId}\` · anonymous ${rep.reporterAnon}`),
    text(`**Reported:** real account \`${rep.reportedDiscordId}\` · anonymous ${rep.reportedAnon}`),
    separator(),
    text(`**Reason**\n${rep.reason.slice(0, 500)}`),
    text(`**Message #${rep.seq}**\n> ${rep.text.slice(0, 1500)}`),
    separator(),
    text(`**Edits:** ${rep.edits.length}\n**Status:** ${rep.deletedAt ? `Deleted at ${rep.deletedAt} (UTC)` : 'Still posted'}\n**Decision:** ${rep.decision || 'Not decided yet'}`),
    ...(rep.inviteUrl ? [text(`**Server invite:** ${rep.inviteUrl}`)] : []),
    text(`-# Filed ${rep.at} (UTC)`),
    ...rows
  ]);
}

// A flagged message, sent to the review channel for you to look at.
function reviewContainer({ seq, anonId, text: body, analysis }) {
  return container(ACCENT.review, [
    text(`**Flagged message #${seq}**`),
    text(`**Anonymous ID:** ${anonId}\n**Score:** ${analysis.score}`),
    text(`**Reasons**\n${analysis.reasons.map(r => `• ${r.label}`).join('\n') || 'None'}`),
    separator(),
    text(`> ${body.slice(0, 1800)}`)
  ]);
}

// The time in brackets (UTC), then Discord's own timestamp, which each reader sees in their own time zone.
function stamp(iso, unix) {
  return `<t:${unix}:f>`;
}

// A new anonymous registration: the anonymous account, the Discord account, the server, and the first message.
function registrationContainer(info) {
  const name = info.displayName && info.displayName !== info.authorName ? ` (display: ${info.displayName})` : '';
  const header = [
    text(`**New GAN registration** · ${info.anonId}`),
    text(`-# Real account \`${info.discordId}\` · ${info.authorName || 'name not available'}${name}`)
  ];
  const blocks = [];
  if (info.avatarUrl) blocks.push({ type: 9, components: header, accessory: { type: 11, media: { url: info.avatarUrl } } });
  else blocks.push(...header);
  blocks.push(separator());
  blocks.push(text(`**Anonymous account**\nID: ${info.anonId} · colour ${info.colour}`));
  blocks.push(text(`**Discord account**\nCreated ${info.accountCreated} (${info.accountAgeDays} days ago)`));
  blocks.push(text(`**Server**\n${info.guildName || 'unknown'} (\`${info.guildId}\`) · channel ${info.channelName || 'unknown'} (\`${info.channelId}\`)`));
  if (info.firstMessage) blocks.push(text(`**First message**\n> ${String(info.firstMessage).slice(0, 300)}`));
  blocks.push(separator());
  if (info.inviteUrl) blocks.push(text(`**Server invite:** ${info.inviteUrl}`));
  blocks.push(text(stamp(info.at, info.unix)));
  if (info.jumpUrl) blocks.push(text(`[Jump to the first message](${info.jumpUrl})`));
  return container(colorFor(info.anonId), blocks);
}

// The rules and the Accept and Reject buttons, sent privately to a user whose first message is held.
function acceptanceContainer({ anonId, rulesText, rows }) {
  return container(ACCENT.rules, [
    text('**GAN rules**'),
    text(rulesText),
    separator(),
    text(`**Your anonymous ID:** ${anonId}\nYour message stays in its channel. It is shared with other servers only if you accept.`),
    ...rows
  ]);
}

// An appeal, sent to the report channel with approve and deny buttons.
function appealContainer({ id, punishmentId, kind, discordId, reason, at, rows }) {
  return container(ACCENT.appeal, [
    text(`**GAN appeal ${id}**`),
    text(`**Punishment:** ${punishmentId} (${kind})\n**Real account:** \`${discordId}\``),
    separator(),
    text(`**Reason**\n${reason.slice(0, 1500)}`),
    text(`-# Filed ${at} (UTC)`),
    ...rows
  ]);
}

// A short notice that replaces a V2 message's content (used when a button is answered).
function notice(body, accent = ACCENT.relay) {
  return container(accent, [text(body)]);
}

// Discord's flag for Components V2. Messages using it cannot also have plain content or embeds.
const COMPONENTS_V2_FLAG = 32768;

module.exports = { timeOf, stamp, colorFor, notice, messageContainer, reportContainer, reviewContainer, registrationContainer, acceptanceContainer, appealContainer, row, splitText, text, ACCENT, COMPONENTS_V2_FLAG, TEXT_LIMIT };
