'use strict';
// The private messages sent to a punished user. Kept apart from Discord code, so it can be tested.
function dmFor(kind, p) {
  const until = p.expiresAt ? new Date(p.expiresAt).toISOString() + ' (UTC)' : null;
  if (kind === 'warn') return `You received a warning in GAN (reference ${p.id}). Warnings have no effect on your access.`;
  if (kind === 'mute') return `You are muted in GAN until ${until} (reference ${p.id}). You can appeal once with !GAN appeal ${p.id} <reason> within 7 days.`;
  if (kind === 'tempban') return `You are temporarily banned from GAN until ${until} (reference ${p.id}). You can appeal once with !GAN appeal ${p.id} <reason> within 7 days.`;
  return `You are permanently banned from GAN (reference ${p.id}). You can appeal once with !GAN appeal ${p.id} <reason> within 7 days.`;
}

module.exports = { dmFor };
