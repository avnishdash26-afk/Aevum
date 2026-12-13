'use strict';
// Durations: 1s, 30m, 2h, 1d, 1w, 1mo, 1y. A month is 30 days and a year is 365 days.
const UNITS = { s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000, mo: 2592000000, y: 31536000000 };
const DEFAULT = '1mo';

// Returns milliseconds, or null if the text is not a valid duration.
function parseDuration(text) {
  const match = String(text || '').trim().toLowerCase().match(/^(\d+)(s|mo|m|h|d|w|y)$/);
  if (!match) return null;
  const amount = parseInt(match[1], 10);
  if (amount < 1) return null;
  return amount * UNITS[match[2]];
}

// Empty input means the default, one month.
function durationOrDefault(text) {
  return text ? parseDuration(text) : parseDuration(DEFAULT);
}

module.exports = { parseDuration, durationOrDefault, UNITS, DEFAULT };
