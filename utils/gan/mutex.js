'use strict';
// Runs jobs one after another for the same key, so two writes to one file never overlap.
const chains = new Map();

function withLock(key, job) {
  const previous = chains.get(key) || Promise.resolve();
  const run = previous.catch(() => {}).then(job);
  const tail = run.catch(() => {});
  chains.set(key, tail);
  tail.then(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  return run;
}

module.exports = { withLock };
