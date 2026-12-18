'use strict';
// Transcripts for any channel. Pure logic, so it can be checked without Discord.
const MAX_MESSAGES = 1000; // the most messages one transcript can hold
const DEFAULT_COUNT = 50;  // used when no reply and no number are given
const PAGE = 100;          // Discord returns at most 100 messages per request

// Collects messages going back from the command, then returns them oldest first.
// - stopId given (a reply): from the replied message to the command. The replied message is included.
// - no stopId: the last `count` messages before the command.
// fetchOlder(beforeId) returns up to 100 messages older than beforeId, newest first.
async function gather({ commandId, count = null, stopId = null, fetchOlder, max = MAX_MESSAGES }) {
  const limit = Math.min(count ?? max, max);
  const out = [];
  let before = commandId;
  let reachedStop = false;
  while (out.length < limit && !reachedStop) {
    const page = await fetchOlder(before);
    if (!page.length) break;
    for (const m of page) {
      if (out.length >= limit) break;
      out.push(m);
      if (stopId && m.id === stopId) {
        reachedStop = true;
        break;
      }
    }
    before = page[page.length - 1].id;
    if (page.length < PAGE) break;
  }
  return { messages: out.reverse(), reachedStop };
}

// The text file. Each message: time, author, ID, text, and any attachment links.
function buildText({ channelName, guildName, messages, requestedBy, startId }) {
  const header = [
    'Channel transcript',
    `Server: ${guildName || 'unknown'}`,
    `Channel: ${channelName || 'unknown'}`,
    `Requested by: ${requestedBy}`,
    startId ? `Starts at the replied message: ${startId}, and ends at the command` : 'The last messages before the command',
    `Messages: ${messages.length}`,
    `Created: ${new Date().toISOString()} (UTC)`,
    '----------------------------------------'
  ];
  const lines = [];
  for (const m of messages) {
    const when = new Date(m.createdAt).toISOString();
    const bot = m.author.bot ? ' [bot]' : '';
    const edited = m.edited ? ' (edited)' : '';
    const reply = m.reference ? ` · reply to ${m.reference}` : '';
    lines.push(`[${when}] ${m.author.username}${bot} (${m.author.id}) · message ${m.id}${reply}${edited}`);
    lines.push(`  ${m.content || '(no text)'}`);
    for (const a of m.attachments || []) lines.push(`  attachment: ${a.name} ${a.url}`);
    if (m.embeds) lines.push(`  embeds: ${m.embeds}`);
  }
  return [...header, ...lines].join('\n') + '\n';
}

module.exports = { gather, buildText, MAX_MESSAGES, DEFAULT_COUNT };
