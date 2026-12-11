'use strict';
const { ContainerBuilder, MessageFlags, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder } = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

const V2 = MessageFlags.IsComponentsV2;
const COOLDOWN_MS = 10 * 1000;
const STEP_MS = 1400;

const cooldowns = new Map();

// Fictional only. The target is always a made-up codename, never a real user,
// and secrets are shown as [REDACTED].
const TARGET = 'AGENT-0427';
const FAKE = {
  location: 'Sector 7, Neo City (fictional)',
  ip: '203.0.113.42 (reserved test range)',
  email: 'agent0427@example.invalid',
  password: '[REDACTED]',
  token: '[REDACTED]',
};

const STAGES = [
  `Tracking ${TARGET}'s location...`,
  `Taking ${TARGET}'s IP address...`,
  `+Grabbing ${TARGET}'s email and password...`,
  `-Grabbing ${TARGET}'s user account token...`,
];

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Builds the card for the current stage. The title and optional logo are always shown.
function card(stageLines, finished) {
  const logo = process.env.HACK_LOGO_URL;
  const header = `## Aevum Hacking Team\n-# Simulation. All data is fictional.`;
  const body = stageLines.join('\n');
  const result = finished
    ? `\n> **User Name:** \`${TARGET}\`\n> **User Location:** \`${FAKE.location}\`\n> **User IP Address:** ||${FAKE.ip}||\n> **User Email:** ${FAKE.email}\n> **User Password:** ||${FAKE.password}||\n> **User Token:** ||${FAKE.token}||\n\n\`\`\`diff\n-Successfully Published on the Dark Web.\n\`\`\``
    : '';
  const text = `${header}\n\`\`\`${finished ? 'md' : 'md'}\n${body}\n\`\`\`${result}`;

  const container = new ContainerBuilder().setAccentColor(config.embedColor);
  if (logo) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(logo))
    );
  } else {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
  }
  return container;
}

module.exports = {
  name: 'hack',
  aliases: [],
  async execute(message) {
    const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      return message.reply({
        components: [new ContainerBuilder().setAccentColor(0xED4245).addTextDisplayComponents(
          new TextDisplayBuilder().setContent(`${EMOJIS.cross} | Slow down\n> Try again in ${Math.ceil(wait / 1000)} second(s).`))],
        flags: V2, allowedMentions: { parse: [] }
      });
    }
    cooldowns.set(message.author.id, Date.now());

    const shown = [];
    const sent = await message.reply({ components: [card([], false)], flags: V2, allowedMentions: { parse: [] } });

    for (const line of STAGES) {
      await sleep(STEP_MS);
      shown.push(line.startsWith('+') ? `+${line.slice(1)}` : line.startsWith('-') ? `-${line.slice(1)}` : `${line}`);
      await sent.edit({ components: [card(shown, false)], flags: V2 }).catch(() => {});
    }

    await sleep(STEP_MS);
    await sent.edit({ components: [card(shown, true)], flags: V2 }).catch(() => {});
  }
};
