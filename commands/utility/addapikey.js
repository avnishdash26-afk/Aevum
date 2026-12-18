'use strict';
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  ModalBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { PROVIDERS, checkWith } = require('../../utils/apiKeyProviders');
const store = require('../../utils/apiKeyStore');

const V2 = MessageFlags.IsComponentsV2;
const EPHEMERAL = MessageFlags.Ephemeral;
const COLLECT_MS = 5 * 60 * 1000;
const AGREE_PREFIX = 'apikey_agree:';
const MODAL_PREFIX = 'apikey_modal:';
const KEY_RE = /^[\x21-\x7E]{8,300}$/;   // printable, no spaces

const NOTICE =
  'Your key is stored encrypted, and only Aevum uses it to answer AI requests in our server. ' +
  'We won\'t use it for any other purpose, and we won\'t share it or misuse it. ' +
  'Once added, the key stays with Aevum. Contributors may receive rewards in a future gift system.';

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorPanel = (reason, detail) =>
  panel(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

// Progress card: one line per provider, updated as each one is checked
function progressPanel(rows, footer) {
  const lines = rows.map(r => `> ${r.icon} ${r.name}${r.note ? ` — ${r.note}` : ''}`).join('\n');
  return panel(`- ${EMOJIS.clock} **Checking your key**\n${lines}${footer ? `\n-# ${footer}` : ''}`);
}

function entryCard(userId, disabled = false) {
  const agree = new ButtonBuilder()
    .setCustomId(`${AGREE_PREFIX}${userId}`)
    .setLabel('I understand and agree')
    .setStyle(ButtonStyle.Primary)
    .setDisabled(disabled);
  return new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `- ${EMOJIS.dev} **Add an API key**\n-# One key per provider per user`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Before you contribute**\n> ${NOTICE}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(new ActionRowBuilder().addComponents(agree));
}

// Runs the whole check for a submitted key. The key is only held in this function.
async function handleSubmit(submit, userId) {
  const key = submit.fields.getTextInputValue('api_key').trim();

  if (!KEY_RE.test(key)) {
    await submit.reply({ components: [errorPanel('Invalid key format', 'Paste the key without spaces.')], flags: V2 | EPHEMERAL });
    return;
  }

  try {
    store.assertConfigured();
  } catch {
    await submit.reply({ components: [errorPanel('Storage is not set up', 'The bot owner needs to set APIKEY_ENCRYPTION_KEY in .env.')], flags: V2 | EPHEMERAL });
    return;
  }

  const hash = store.hashKey(key);
  if (store.findByHash(hash)) {
    await submit.reply({ components: [errorPanel('Key already added', 'This key is already in the pool.')], flags: V2 | EPHEMERAL });
    return;
  }

  const enabled = PROVIDERS.filter(p => p.enabled);
  const rows = enabled.map(p => ({ id: p.id, name: p.name, icon: EMOJIS.clock, note: '' }));
  await submit.reply({ components: [progressPanel(rows)], flags: V2 | EPHEMERAL });

  let accepted = null;
  let anyUnclear = false;
  for (let i = 0; i < enabled.length; i++) {
    const res = await checkWith(enabled[i], key);
    if (res.result === 'valid' || res.result === 'valid-no-credit') {
      rows[i].icon = EMOJIS.tick;
      rows[i].note = res.result === 'valid' ? 'approved' : 'approved, no credit right now';
      accepted = { provider: enabled[i], status: res.result === 'valid' ? 'working' : 'exhausted' };
      for (let j = i + 1; j < rows.length; j++) {
        rows[j].icon = '▫️';
        rows[j].note = 'skipped';
      }
      await submit.editReply({ components: [progressPanel(rows, 'Approved. Saving your key…')] }).catch(() => {});
      break;
    }
    if (res.result === 'invalid') {
      rows[i].icon = EMOJIS.cross;
      rows[i].note = 'rejected';
    } else {
      rows[i].icon = EMOJIS.warn;
      rows[i].note = 'could not confirm';
      anyUnclear = true;
    }
    await submit.editReply({ components: [progressPanel(rows)] }).catch(() => {});
  }

  if (!accepted) {
    const reason = anyUnclear ? 'Could not confirm this key' : 'Key not accepted';
    const detail = anyUnclear
      ? 'No provider could confirm it right now. Try again later.'
      : 'Every provider rejected this key.';
    await submit.editReply({ components: [errorPanel(reason, detail)] }).catch(() => {});
    return;
  }

  if (store.userHasProvider(userId, accepted.provider.id)) {
    await submit.editReply({
      components: [errorPanel(`You already added a ${accepted.provider.name} key`, 'One key per provider. You can add a new one once the bot marks your current key as dead.')]
    }).catch(() => {});
    return;
  }

  try {
    store.removeDeadFor(userId, accepted.provider.id);
    store.addRecord({
      userId,
      providerId: accepted.provider.id,
      providerName: accepted.provider.name,
      key,
      status: accepted.status
    });
  } catch (error) {
    console.error('❌ Failed to save API key:', error.message);
    await submit.editReply({ components: [errorPanel('Could not save your key', 'Please try again later.')] }).catch(() => {});
    return;
  }

  const creditLine = accepted.status === 'working'
    ? 'The key is working and will be used for AI requests.'
    : 'The key is approved but has no credit right now. It will be used once it has credit again.';
  await submit.editReply({
    components: [panel(
      `- ${EMOJIS.tick} **Key approved**\n` +
      `> Thank you for contributing! Your **${accepted.provider.name}** key was approved and saved.\n` +
      `> Preview: \`${store.previewOf(key)}\`\n` +
      `> ${creditLine}`, 0x57F287)]
  }).catch(() => {});
}

module.exports = {
  name: 'addapikey',
  aliases: [],
  async execute(message) {
    const userId = message.author.id;
    const sent = await message.reply({ components: [entryCard(userId)], flags: V2, allowedMentions: { parse: [] } });

    const collector = sent.createMessageComponentCollector({
      filter: i => i.customId === `${AGREE_PREFIX}${userId}`,
      time: COLLECT_MS
    });

    collector.on('collect', async interaction => {
      if (interaction.user.id !== userId) {
        await interaction.reply({ components: [errorPanel('Not your command', 'Only the person who ran this can add a key.')], flags: V2 | EPHEMERAL }).catch(() => {});
        return;
      }

      const modal = new ModalBuilder()
        .setCustomId(`${MODAL_PREFIX}${userId}`)
        .setTitle('Add an API key')
        .addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('api_key')
            .setLabel('Paste your API key')
            .setStyle(TextInputStyle.Short)
            .setMinLength(8)
            .setMaxLength(300)
            .setRequired(true)
            .setPlaceholder('Only you can see this form')
        ));
      await interaction.showModal(modal).catch(() => {});

      const submit = await interaction.awaitModalSubmit({
        time: 2 * 60 * 1000,
        filter: s => s.customId === `${MODAL_PREFIX}${userId}` && s.user.id === userId
      }).catch(() => null);
      if (!submit) return;

      await handleSubmit(submit, userId);
    });

    collector.on('end', async () => {
      await sent.edit({ components: [entryCard(userId, true)], flags: V2 }).catch(() => {});
    });
  }
};
