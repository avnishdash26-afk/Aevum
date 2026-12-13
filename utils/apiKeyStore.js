'use strict';
// Encrypted storage for contributed API keys (AES-256-GCM). Records live in database/apikeys.json on the host.
// The encryption key comes from APIKEY_ENCRYPTION_KEY in .env: 64 hex characters, or any passphrase.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'database', 'apikeys.json');

function encryptionKey() {
  const raw = process.env.APIKEY_ENCRYPTION_KEY;
  if (!raw) throw new Error('APIKEY_ENCRYPTION_KEY is missing from .env');
  return /^[0-9a-fA-F]{64}$/.test(raw)
    ? Buffer.from(raw, 'hex')
    : crypto.createHash('sha256').update(raw).digest();
}

function assertConfigured() {
  encryptionKey();
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

function decrypt(box) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8');
}

// SHA-256 of the key, used to stop the same key being added twice
const hashKey = key => crypto.createHash('sha256').update(key).digest('hex');

// Shows only the first and last four characters
const previewOf = key => (key.length > 10 ? `${key.slice(0, 4)}…${key.slice(-4)}` : '••••');

function load() {
  try {
    if (!fs.existsSync(FILE)) {
      fs.writeFileSync(FILE, JSON.stringify({ records: [] }, null, 2));
      return { records: [] };
    }
    const raw = fs.readFileSync(FILE, 'utf8');
    const data = raw.trim() ? JSON.parse(raw) : { records: [] };
    return { records: Array.isArray(data.records) ? data.records : [] };
  } catch (error) {
    console.error('❌ Failed to load apikeys.json:', error);
    return { records: [] };
  }
}

function save(data) {
  try {
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save apikeys.json:', error);
  }
}

// Public view of a record: never includes the encrypted key
function publicView(record) {
  return {
    id: record.id,
    providerId: record.providerId,
    providerName: record.providerName,
    userId: record.userId,
    preview: record.preview,
    status: record.status,
    addedAt: record.addedAt
  };
}

function findByHash(hash) {
  const record = load().records.find(r => r.keyHash === hash);
  return record ? publicView(record) : null;
}

// A dead key does not occupy the user's slot for that provider
function userHasProvider(userId, providerId) {
  return load().records.some(r => r.userId === String(userId) && r.providerId === providerId && r.status !== 'dead');
}

// Removes the user's dead key for a provider, so a new one can be added
function removeDeadFor(userId, providerId) {
  const data = load();
  const before = data.records.length;
  data.records = data.records.filter(r => !(r.userId === String(userId) && r.providerId === providerId && r.status === 'dead'));
  if (data.records.length !== before) save(data);
}

// Stores a key. Expects the caller to have checked duplicates and provider limits.
function addRecord({ userId, providerId, providerName, key, status }) {
  const data = load();
  const record = {
    id: crypto.randomUUID(),
    userId: String(userId),
    providerId,
    providerName,
    keyHash: hashKey(key),
    preview: previewOf(key),
    encrypted: encrypt(key),
    status: status || 'working',
    addedAt: Date.now()
  };
  data.records.push(record);
  save(data);
  return publicView(record);
}

function listRecords() {
  return load().records.map(publicView);
}

function removeRecord(id) {
  const data = load();
  const before = data.records.length;
  data.records = data.records.filter(r => r.id !== id);
  if (data.records.length === before) return false;
  save(data);
  return true;
}

function setStatus(id, status) {
  const data = load();
  const record = data.records.find(r => r.id === id);
  if (!record) return false;
  record.status = status;
  save(data);
  return true;
}

// Decrypts one record's key. Only for making AI requests; never shown or logged.
function keyFor(id) {
  const record = load().records.find(r => r.id === id);
  return record ? decrypt(record.encrypted) : null;
}

module.exports = {
  assertConfigured, hashKey, previewOf, findByHash, userHasProvider,
  addRecord, listRecords, removeRecord, removeDeadFor, setStatus, keyFor, FILE
};
