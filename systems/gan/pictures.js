'use strict';
// Pictures for anonymous IDs. The owner can switch the style for the whole network with !ganstyle.
// Each style keeps its own pictures, so switching back does not redraw them.
// No two IDs share a picture within a style: if one repeats, a new variant of the seed is made until it is unique.
// The packages are loaded only when a picture is first needed, so GAN can start without them.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SIZE = 256;
const MAX_TRIES = 50;
const DEFAULT_STYLE = 'thumbs';
// The styles the owner can choose from, and the DiceBear export each one uses.
const STYLES = {
  'thumbs': 'thumbs',
  'adventurer-neutral': 'adventurerNeutral',
  'bottts-neutral': 'botttsNeutral'
};

function createPictures({ dataDir }) {
  const root = path.join(dataDir, 'pictures');
  const settingFile = path.join(root, 'style.txt');
  const memory = new Map(); // `${style}:${anonId}` -> PNG bytes

  const readStyle = () => {
    try {
      const saved = fs.readFileSync(settingFile, 'utf8').trim();
      return STYLES[saved] ? saved : DEFAULT_STYLE;
    } catch (error) {
      return DEFAULT_STYLE;
    }
  };

  // Switches the style for the whole network. Returns false for a style that is not in the list.
  const setStyle = name => {
    if (!STYLES[name]) return false;
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(settingFile, name);
    return true;
  };

  const getStyle = () => readStyle();
  const styles = () => Object.keys(STYLES);

  // The PNG for an anonymous ID in the current style. Created once per style, then read from disk.
  async function get(anonId) {
    const style = readStyle();
    const key = `${style}:${anonId}`;
    if (memory.has(key)) return memory.get(key);

    const dir = path.join(root, style);
    const indexFile = path.join(dir, 'index.json');
    const file = path.join(dir, `${anonId}.png`);
    if (fs.existsSync(file)) {
      const png = fs.readFileSync(file);
      memory.set(key, png);
      return png;
    }

    // Loaded here, so the rest of GAN can start even if these packages are not installed.
    const { createAvatar } = require('@dicebear/core');
    const collection = require('@dicebear/collection');
    const sharp = require('sharp');
    const style_ = collection[STYLES[style]];

    let registry = { usedHashes: {} };
    try {
      registry = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
    } catch (error) {
      // No registry yet for this style.
    }

    let seed = anonId;
    let svg = '';
    let hash = '';
    for (let n = 0; n < MAX_TRIES; n++) {
      svg = createAvatar(style_, { seed }).toString();
      hash = crypto.createHash('sha1').update(svg).digest('hex');
      const owner = registry.usedHashes[hash];
      if (!owner || owner === anonId) break;
      seed = `${anonId}-${n + 1}`;
    }
    const png = await sharp(Buffer.from(svg)).resize(SIZE, SIZE).png().toBuffer();

    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, png);
    registry.usedHashes[hash] = anonId;
    fs.writeFileSync(`${indexFile}.tmp`, JSON.stringify(registry));
    fs.renameSync(`${indexFile}.tmp`, indexFile);
    memory.set(key, png);
    return png;
  }

  return { get, setStyle, getStyle, styles };
}

const pictureName = anonId => `picture-${String(anonId)}.png`;

module.exports = { createPictures, pictureName, STYLES };
