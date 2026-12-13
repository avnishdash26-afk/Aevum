'use strict';
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const premium = require('../../systems/premiumManager');
const { panel, V2 } = require('../../systems/premiumInteractions');

// Every premium command appears here, tagged by who may use it.
const SECTIONS = [
  { access: 'both', title: 'Owner & Special Friends', lines: [
    '`!enablepremium <duration>` — Enable or extend Premium in this server. Special Friends start the private activation flow.'
  ]},
  { access: 'owner', title: 'Owner only', lines: [
    '`!removepremium <server ID>` — End Premium immediately',
    '`!pplist` — List permanent Premium servers',
    '`!add-special-friend <user>` — Add a Special Friend and privately send their code',
    '`!remove-special-friend <user>` — Remove Special Friend access',
    '`!special-friend-list` — Privately list Special Friends and their codes',
    '`!ownerhelp` — Show this page'
  ]},
  { access: 'sf', title: 'Special Friends only', lines: [
    '`!resetredeem` — Rotate your own redeem code (confirmation required)',
    '`!redeempremium <duration>` — Start the private activation flow (alias: `!activatepremium`, `!claimpremium`)'
  ]},
  { access: 'both', title: 'Premium-gated commands', lines: [
    '`!math <expression>` — Maths calculator and learning centre (Premium servers only)'
  ]}
];

module.exports = {
  name: 'ownerhelp',
  async execute(message) {
    const isOwner = message.author.id === String(config.ownerId);
    const isSF = await premium.isActiveSpecialFriend(message.author.id);

    // Hidden from everyone else: no reply at all, so the command is not revealed.
    if (!isOwner && !isSF) return;

    const visible = SECTIONS.filter(section => {
      if (isOwner) return true;
      return section.access === 'sf' || section.access === 'both';
    });

    const body = [`- ${EMOJIS.crown} **Premium Command Help**`, `-# Prefix: \`${config.prefix}\``];
    for (const section of visible) {
      body.push('', `**${section.title}**`, ...section.lines.map(line => `> ${line}`));
    }
    body.push('', '-# Reply to an approval DM with `confirm` or `reject`. Units: s, m, h, d, w, mo (30 days), y (365 days), permanent.');

    try {
      await message.author.send({ components: [panel(body.join('\n'))], flags: V2, allowedMentions: { parse: [] } });
    } catch {
      // Could not DM: reply without listing anything, so the command is not exposed publicly.
      return;
    }
    return message.reply({
      components: [panel(`- ${EMOJIS.tick} **Help sent**\n> Check your DMs.`, 0x57F287)],
      flags: V2,
      allowedMentions: { parse: [] }
    });
  }
};
