'use strict';
// Storage in the "anonymous-messages" folder.
// Records go into JSON Lines files: one record per line. When a file reaches the size limit, a new file is started.
// Small settings files are written to a temporary file first, then renamed, so a crash can't leave half a file.
const fs = require('fs');
const path = require('path');
const { withLock } = require('./mutex');

const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

function createStore({ dir, maxBytes = DEFAULT_MAX_BYTES }) {
  fs.mkdirSync(dir, { recursive: true });

  const fileName = (category, n) => `${category}-${String(n).padStart(4, '0')}.jsonl`;
  const filesOf = category => fs.readdirSync(dir)
    .filter(f => new RegExp(`^${category}-\\d{4}\\.jsonl$`).test(f))
    .sort();
  const numberOf = f => parseInt(f.match(/-(\d{4})\.jsonl$/)[1], 10);

  // The file new records go into: the newest file, or a new one if the newest is full.
  function currentFile(category) {
    const files = filesOf(category);
    if (!files.length) return path.join(dir, fileName(category, 1));
    const last = files[files.length - 1];
    if (fs.statSync(path.join(dir, last)).size >= maxBytes) {
      return path.join(dir, fileName(category, numberOf(last) + 1));
    }
    return path.join(dir, last);
  }

  // Adds one record as one line. Writes for the same category run one at a time.
  function append(category, record) {
    return withLock(`${dir}:${category}`, async () => {
      const file = currentFile(category);
      await fs.promises.appendFile(file, JSON.stringify(record) + '\n', 'utf8');
      return path.basename(file);
    });
  }

  // Reads every record of a category, in order across all its files.
  // A broken line (for example, one cut short by a crash) is skipped and counted, not treated as data.
  function readAll(category) {
    const records = [];
    let skipped = 0;
    for (const f of filesOf(category)) {
      for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          records.push(JSON.parse(line));
        } catch (error) {
          skipped++;
        }
      }
    }
    return { records, skipped };
  }

  return { append, readAll, dir };
}

async function writeJsonAtomic(file, data) {
  const tmp = `${file}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.promises.rename(tmp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return fallback;
  }
}

module.exports = { createStore, writeJsonAtomic, readJson, DEFAULT_MAX_BYTES };
