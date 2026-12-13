'use strict';
// !GAN history: a user's own recent GAN messages. Shows a short "searching" animation while it looks.
const FRAMES = ['Searching', 'Searching.', 'Searching..', 'Searching...'];

function recentFor(store, discordId, limit = 10) {
  return store.readAll('events').records
    .filter(e => e.type === 'sent' && e.discordId === discordId)
    .slice(-limit)
    .reverse();
}

// Runs the animation while the work is done. `frame(text)` updates the message.
async function withSearchAnimation(frame, work, { delayMs = 400, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let i = 0;
  let done = false;
  const result = work().then(v => { done = true; return v; });
  while (!done) {
    await frame(FRAMES[i % FRAMES.length]);
    i += 1;
    await sleep(delayMs);
  }
  return result;
}

function historyText(records) {
  if (!records.length) return 'You have no GAN messages yet.';
  return records.map(r => `#${r.seq} · ${r.at}\\n> ${r.text.slice(0, 150)}`).join('\\n');
}

module.exports = { recentFor, withSearchAnimation, historyText, FRAMES };
