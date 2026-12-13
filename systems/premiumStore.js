'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', 'database');
const DATA_FILE = path.join(DATA_DIR, 'premium.json');
const BACKUP_FILE = path.join(DATA_DIR, 'premium.json.bak');
const JOURNAL_FILE = path.join(DATA_DIR, 'premium.json.journal');
const TEMP_FILE = path.join(DATA_DIR, 'premium.json.tmp');

function emptyState() {
  return {
    version: 1,
    specialFriends: {},
    premiums: {},
    pendingApprovals: {},
    activationSessions: {},
    resetRequests: {},
    attempts: {}
  };
}

function validateState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1) return false;
  for (const key of ['specialFriends', 'premiums', 'pendingApprovals', 'activationSessions', 'resetRequests', 'attempts']) {
    if (!value[key] || typeof value[key] !== 'object' || Array.isArray(value[key])) return false;
  }
  return true;
}

async function readValid(file) {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    return validateState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function atomicWrite(file, data) {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(temp, data, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temp, file);
}

let state = emptyState();
let loaded = false;
let queue = Promise.resolve();

async function load() {
  if (loaded) return structuredClone(state);
  await fs.mkdir(DATA_DIR, { recursive: true });

  const journalExists = await fs.access(JOURNAL_FILE).then(() => true, () => false);
  const primary = await readValid(DATA_FILE);
  let main = primary;
  if (!main && journalExists) main = await readValid(BACKUP_FILE);
  if (!main) main = await readValid(BACKUP_FILE);

  state = main || emptyState();
  if (!primary || journalExists) {
    await atomicWrite(DATA_FILE, `${JSON.stringify(state, null, 2)}\n`);
  }

  // A valid main file is either the old or new complete snapshot. If it is
  // malformed, the backup above restores the last known-good snapshot.
  await Promise.all([
    fs.unlink(JOURNAL_FILE).catch(() => {}),
    fs.unlink(TEMP_FILE).catch(() => {})
  ]);
  loaded = true;
  return structuredClone(state);
}

function getState() {
  if (!loaded) throw new Error('Premium store has not been loaded. Call load() first.');
  return structuredClone(state);
}

function update(mutator) {
  const operation = queue.then(async () => {
    await load();
    const draft = structuredClone(state);
    const result = await mutator(draft);
    if (!validateState(draft)) throw new Error('Premium state validation failed; update was not saved.');

    await fs.mkdir(DATA_DIR, { recursive: true });
    const previous = `${JSON.stringify(state, null, 2)}\n`;
    const next = `${JSON.stringify(draft, null, 2)}\n`;

    // Journal + backup + atomic rename make recovery deterministic after a crash.
    await atomicWrite(BACKUP_FILE, previous);
    await fs.writeFile(TEMP_FILE, next, { encoding: 'utf8', mode: 0o600 });
    await atomicWrite(JOURNAL_FILE, JSON.stringify({ version: 1, startedAt: Date.now() }));
    await fs.rename(TEMP_FILE, DATA_FILE);
    state = draft;
    await fs.unlink(JOURNAL_FILE).catch(() => {});
    return result;
  });
  queue = operation.catch(() => {});
  return operation;
}

module.exports = { load, getState, update, DATA_FILE };
