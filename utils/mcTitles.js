// Community nicknames for Minecraft players, keyed by lowercase username.
// These are fan-given nicknames, not official Minecraft titles. Add more here.
const TITLES = {
  senpaispider: 'God of Spiders'
};

function titleFor(name) {
  return TITLES[String(name || '').toLowerCase()] || null;
}

module.exports = { titleFor };
