'use strict';
// Sends relay jobs to Discord.
// Jobs for the same channel run one after another, in the order they were added, so a message is always
// sent before its later edit or delete. Channels run side by side, and each channel waits a short gap between jobs.
// Every pending job is saved to disk first, so unfinished work resumes after a restart.
const path = require('path');
const { readJson, writeJsonAtomic } = require('./storage');
const { withLock } = require('./mutex');

const MAX_TRIES = 5;

function createQueue({ dir, send, onFailed = () => {}, minGapMs = 1200, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  const file = path.join(dir, 'queue.json');
  let jobs = readJson(file, []);
  let lastId = jobs.reduce((max, j) => Math.max(max, j.id), 0);
  const lanes = new Map();

  const persist = () => withLock('queue-file', () => writeJsonAtomic(file, jobs));

  // Runs one channel's jobs until none are ready.
  async function runLane(channelId) {
    for (;;) {
      const now = Date.now();
      const job = jobs.find(j => j.channelId === channelId && (j.notBefore || 0) <= now);
      if (!job) break;
      try {
        await send(job);
        jobs = jobs.filter(j => j.id !== job.id);
        await persist();
      } catch (error) {
        job.tries = (job.tries || 0) + 1;
        const waitMs = error.retryAfterMs ?? 5000;
        if (error.permanent || job.tries >= MAX_TRIES) {
          jobs = jobs.filter(j => j.id !== job.id);
          await persist();
          await onFailed(job, error);
        } else {
          job.notBefore = Date.now() + waitMs;
          await persist();
        }
      }
      await sleep(minGapMs);
    }
    lanes.delete(channelId);
  }

  function kick(channelId) {
    if (!lanes.has(channelId)) lanes.set(channelId, runLane(channelId));
  }

  async function enqueue(job) {
    lastId += 1;
    jobs.push({ ...job, id: lastId, tries: 0, notBefore: 0 });
    await persist();
    kick(job.channelId);
    return lastId;
  }

  // Restarts the lanes for jobs left over from before a restart.
  function resume() {
    for (const channelId of new Set(jobs.map(j => j.channelId))) kick(channelId);
  }

  return {
    enqueue,
    resume,
    pending: () => jobs.length,
    idle: () => Promise.all([...lanes.values()])
  };
}

module.exports = { createQueue, MAX_TRIES };
