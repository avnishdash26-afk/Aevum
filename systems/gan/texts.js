'use strict';
// The rules and the messages users see. Kept in one place, so changes are easy to review.
const RULES_TEXT = [
  'GAN is an anonymous chat shared between servers. Your messages show an anonymous ID, not your name.',
  '• Do not share personal details, such as your name, location, phone number, or any social media handle or ID.',
  '• Do not send threats, harassment, hate speech, sexual content, scams, or illegal content.',
  '• Only text and Discord built-in stickers are allowed. Attachments and custom server stickers are not.',
  '• Moderators can see the real account behind an anonymous ID, for moderation purposes.',
  '• Punishments follow your Discord account. Reports can be made with !GAN report.'
].join('\\n');

const RESULT_TEXT = {
  sent: 'Accepted. Your message is now shared with the other GAN servers.',
  accepted: 'Accepted. Your message is now shared with the other GAN servers.',
  'rejected-by-user': 'Rejected. Your message will not be shared.',
  'nothing-held': 'There is no pending message to answer.',
  'blocked-on-accept': 'That message breaks a GAN rule, so it cannot be shared.'
};

module.exports = { RULES_TEXT, RESULT_TEXT };
