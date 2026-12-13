'use strict';
// Mutual blocks. If A blocks B, neither can reply to the other's GAN messages. Blocks are private: only the owner can see them.
function createBlocks(store) {
  const blocks = new Set(); // "blocker>blocked"

  for (const r of store.readAll('blocks').records) {
    if (r.type === 'block') blocks.add(`${r.blockerId}>${r.blockedId}`);
    if (r.type === 'unblock') blocks.delete(`${r.blockerId}>${r.blockedId}`);
  }

  return {
    async block(blockerId, blockedId) {
      if (blocks.has(`${blockerId}>${blockedId}`)) return false;
      blocks.add(`${blockerId}>${blockedId}`);
      await store.append('blocks', { type: 'block', blockerId, blockedId, at: new Date().toISOString() });
      return true;
    },
    async unblock(blockerId, blockedId) {
      if (!blocks.has(`${blockerId}>${blockedId}`)) return false;
      blocks.delete(`${blockerId}>${blockedId}`);
      await store.append('blocks', { type: 'unblock', blockerId, blockedId, at: new Date().toISOString() });
      return true;
    },
    // True if either account has blocked the other.
    between: (a, b) => blocks.has(`${a}>${b}`) || blocks.has(`${b}>${a}`),
    blockedBy: blockerId => [...blocks].filter(k => k.startsWith(`${blockerId}>`)).map(k => k.split('>')[1])
  };
}

module.exports = { createBlocks };
