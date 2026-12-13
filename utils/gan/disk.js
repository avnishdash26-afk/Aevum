'use strict';
// Disk check for the host. Warns when the drive is at or above the warning level (70% by default).
const fs = require('fs');

function diskUsage(dir, statfs = fs.statfsSync) {
  const s = statfs(dir);
  const total = s.blocks * s.bsize;
  const free = s.bavail * s.bsize;
  const used = total - free;
  return { totalBytes: total, freeBytes: free, usedPercent: total ? Math.round((used / total) * 100) : 0 };
}

function checkDisk(dir, { warnAt = 70, statfs } = {}) {
  const usage = diskUsage(dir, statfs);
  return { ...usage, warn: usage.usedPercent >= warnAt, warnAt };
}

module.exports = { checkDisk, diskUsage };
