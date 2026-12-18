// Formats a Mojang UUID (32 characters) as 8-4-4-4-12
function formatUuid(u) {
  const s = String(u || '');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

module.exports = { formatUuid };
