'use strict';
const crypto = require('crypto');
const {
  AttachmentBuilder,
  ContainerBuilder,
  FileBuilder,
  MessageFlags,
  PermissionsBitField,
  SeparatorBuilder,
  TextDisplayBuilder
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const settings = require('../../utils/codeSettings');
const assistant = require('../../utils/codeAssistant');
const { logRun } = require('../../utils/codeLog');

const V2 = MessageFlags.IsComponentsV2;
const COOLDOWN_MS = 10 * 1000;
const INLINE_LIMIT = 1800;      // code longer than this is always attached as files
const NAME_MAX = 50;

const cooldowns = new Map();

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorPanel = (reason, detail) =>
  panel(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

// Safe file name: lowercase letters, digits, dot, dash, underscore; one dot only; keeps an extension
function cleanName(raw, fallbackExt = '.txt') {
  let name = String(raw || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9._-]/g, '');
  name = name.replace(/\.{2,}/g, '.').replace(/^\.+/, '');
  if (!name) return null;
  if (!/\.[a-z0-9]{1,8}$/.test(name)) name += fallbackExt;
  if (name.length > NAME_MAX) {
    const ext = name.slice(name.lastIndexOf('.'));
    name = name.slice(0, NAME_MAX - ext.length) + ext;
  }
  return name.length >= 3 ? name : null;
}

// Words that mean the user wants the answer as a file
// Only an explicit request for a file counts. Negations such as "not in files" are ignored.
const FILE_NEGATED = /\b(not|no|without|never|don'?t|do not|instead of|rather than)\b[^.!?\n]{0,25}\b(files?|attachments?)\b/i;
const FILE_ASKED = /\b(attach|attachment|attached|download)\b|\b(in|as|into)\s+(a\s+|an\s+|one\s+|single\s+)?(file|files|attachment)\b|\b(give|send|make|create|write|put|export|save)\s+(me\s+)?(it\s+|this\s+|that\s+|the\s+code\s+|everything\s+)?(in\s+|as\s+|into\s+)?(a\s+|an\s+|one\s+|single\s+)?(file|files)\b/i;
const wantsFile = text => {
  const t = text || '';
  return !FILE_NEGATED.test(t) && FILE_ASKED.test(t);
};

const LANG = { js: 'js', mjs: 'js', ts: 'ts', html: 'html', css: 'css', py: 'python', json: 'json', md: 'md', sql: 'sql', java: 'java', cpp: 'cpp', c: 'c', rs: 'rust', go: 'go', sh: 'bash', php: 'php', rb: 'ruby', txt: '' };
const langOf = name => LANG[name.slice(name.lastIndexOf('.') + 1)] ?? '';

const clip = (text, max) => (text.length > max ? text.slice(0, max - 1) + '…' : text);

const makeId = () => crypto.randomBytes(3).toString('hex');

function newRun(client, message, command, enhance) {
  return {
    client,
    message,
    logId: makeId(),
    startedAt: Date.now(),
    command,
    enhance,
    enhanceFailed: false,
    fileMode: false,
    stats: { tokens: { prompt: 0, completion: 0, total: 0, reported: false }, attempts: [] },
    rawRequest: command,
    enhancedPrompt: null,
    threadRound: 1,
    hadContext: false,
    aiMs: null,
    fileSizes: [],
    ok: false,
    stage: null,
    error: null,
    provider: null,
    model: null,
    responseText: null,
    files: []
  };
}

// Logs a run that stopped early (cooldown, bad input, settings, or an error)
function fail(run, stage, error) {
  run.ok = false;
  run.stage = stage;
  run.error = error;
  return logRun(run);
}

// Builds the answer card and the files to attach
function renderAnswer(result, { fileMode, requestedName }) {
  const parsed = result.parsed;
  const card = new ContainerBuilder().setAccentColor(config.embedColor);
  const files = [];

  // The reply was not in the expected shape: send the raw text, never raw JSON
  if (!parsed) {
    const raw = result.raw.trim();
    if (raw.startsWith('{')) {
      const cut = result.finishReason === 'length';
      return { components: [errorPanel('Could not format the answer', cut ? 'The answer was too long and got cut off. Ask again, or ask for one part at a time.' : 'The AI reply was malformed. Ask again.')], files: [], malformed: true };
    }
    card.addTextDisplayComponents(new TextDisplayBuilder().setContent(`- ${EMOJIS.dev} **Code help**`));
    if (fileMode || raw.length > INLINE_LIMIT) {
      const name = cleanName(requestedName) || 'answer.md';
      files.push(new AttachmentBuilder(Buffer.from(raw, 'utf8'), { name }));
      card.addSeparatorComponents(new SeparatorBuilder())
        .addFileComponents(new FileBuilder().setURL(`attachment://${name}`));
    } else {
      card.addTextDisplayComponents(new TextDisplayBuilder().setContent(clip(raw, 3500)));
    }
    return { components: [card], files, names: files.map(f => f.name) };
  }

  const totalLength = parsed.files.reduce((sum, f) => sum + f.content.length, 0);
  const attach = fileMode || totalLength > INLINE_LIMIT || parsed.files.length === 0 && result.raw.trim().length > INLINE_LIMIT;
  const names = parsed.files.map((f, i) => (parsed.files.length === 1 && requestedName ? cleanName(requestedName) : null) || cleanName(f.name) || `file-${i + 1}.txt`);

  card.addTextDisplayComponents(new TextDisplayBuilder().setContent(
    `- ${EMOJIS.dev} **Code help**` + (parsed.message ? `\n> ${clip(parsed.message, 500)}` : '')));

  if (attach && parsed.files.length) {
    card.addSeparatorComponents(new SeparatorBuilder());
    parsed.files.forEach((f, i) => {
      files.push(new AttachmentBuilder(Buffer.from(f.content, 'utf8'), { name: names[i] }));
      card.addFileComponents(new FileBuilder().setURL(`attachment://${names[i]}`));
    });
  } else if (parsed.files.length) {
    parsed.files.forEach((f, i) => {
      card.addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
          `**${names[i]}**\n\`\`\`${langOf(names[i])}\n${f.content}\n\`\`\``));
    });
  } else if (fileMode || result.raw.trim().length > INLINE_LIMIT) {
    const name = cleanName(requestedName) || 'answer.md';
    files.push(new AttachmentBuilder(Buffer.from(result.raw.trim(), 'utf8'), { name }));
    card.addSeparatorComponents(new SeparatorBuilder())
      .addFileComponents(new FileBuilder().setURL(`attachment://${name}`));
  } else {
    card.addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(clip(result.raw.trim(), 3500)));
  }

  const notes = [];
  if (parsed.notes.whyNames) notes.push(`> **Names:** ${clip(parsed.notes.whyNames, 200)}`);
  if (parsed.notes.whyStyle) notes.push(`> **Style:** ${clip(parsed.notes.whyStyle, 200)}`);
  if (notes.length) {
    card.addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Why these choices**\n${notes.join('\n')}`));
  }
  if (parsed.notes.remaining.length) {
    card.addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `**Still to do**\n${parsed.notes.remaining.map(r => `> ${clip(r, 200)}`).join('\n')}`));
  }
  if (parsed.notes.setup.length) {
    card.addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `**Setup**\n${parsed.notes.setup.map((s, i) => `> ${i + 1}. ${clip(s, 200)}`).join('\n')}`));
  }

  return { components: [card], files, names };
}

// Shared by a first question and a follow-up: asks the AI, shows the answer, and logs the run
async function answerTurn(run, { userPrompt, fileMode, requestedName, history, hadContext }) {
  run.fileMode = fileMode;
  run.hadContext = Boolean(hadContext);
  run.threadRound = Math.floor(history.length / 2) + 1;
  run.rawRequest = userPrompt;
  run.requestedFile = requestedName || null;
  const message = run.message;

  let prompt = userPrompt;
  if (run.enhance) {
    prompt = await assistant.enhancePrompt(userPrompt, run.stats);
    run.enhanceFailed = run.stats.enhanceFailed === true;
    run.enhancedPrompt = prompt;
  }

  const messages = [
    { role: 'system', content: assistant.QUALITY_RULES },
    ...history,
    { role: 'user', content: prompt }
  ];

  const thinking = await message.reply({
    components: [panel(`- ${EMOJIS.clock} **Working on it…**`)],
    flags: V2, allowedMentions: { parse: [] }
  });

  let result = null;
  const aiStart = Date.now();
  try {
    result = await assistant.generate(messages, run.stats);
    run.aiMs = Date.now() - aiStart;
  } catch (error) {
    await fail(run, 'ai', error.message);
    await thinking.edit({ components: [errorPanel('No answer right now', 'Something went wrong. Try again later.')], flags: V2 }).catch(() => {});
    return;
  }

  if (!result) {
    await fail(run, 'ai', 'No AI key could answer');
    await thinking.edit({ components: [errorPanel('No answer right now', 'No AI key could answer. Try again later.')], flags: V2 }).catch(() => {});
    return;
  }

  run.provider = result.provider;
  run.model = result.model;
  run.responseText = result.raw;
  run.limits = result.limits || null;

  // The AI decides from the whole request; the word rules are only a fallback when its reply has no decision
  let view;
  const aiDecision = result.parsed ? result.parsed.wantsFile : null;
  const finalFileMode = requestedName !== null || (typeof aiDecision === 'boolean' ? aiDecision : fileMode);
  run.fileMode = finalFileMode;
  try {
    view = renderAnswer(result, { fileMode: finalFileMode, requestedName });
  } catch (error) {
    await fail(run, 'render', error.message);
    await thinking.edit({ components: [errorPanel('Could not show the answer', 'Please ask again.')], flags: V2 }).catch(() => {});
    return;
  }

  if (view.malformed) {
    await fail(run, 'format', result.finishReason === 'length' ? 'The answer was cut off by the token limit (finish reason: length)' : 'The AI reply was malformed JSON');
    await thinking.edit({ components: view.components, flags: V2 }).catch(() => {});
    return;
  }

  run.files = view.names || [];
  run.outputFiles = view.files || [];
  run.fileSizes = (view.files || []).map(f => (Buffer.isBuffer(f.attachment) ? f.attachment.length : 0));
  try {
    await thinking.edit({ components: view.components, files: view.files, attachments: [], flags: V2, allowedMentions: { parse: [] } });
  } catch (error) {
    await fail(run, 'send', error.message);
    return;
  }

  // This reply becomes the thread that its author can continue
  assistant.remember(thinking.id, {
    userId: message.author.id,
    channelId: message.channel.id,
    fileMode: finalFileMode,
    requestedName,
    history: [...history, { role: 'user', content: userPrompt }, { role: 'assistant', content: result.raw }]
  });

  run.ok = true;
  run.stage = 'answered';
  await logRun(run);
}

// Replies to a code answer continue that user's thread only
function attachThreadListener(client) {
  if (client.mcCodeThreadListener) return;
  client.mcCodeThreadListener = true;
  client.on('messageCreate', message => {
    onThreadReply(client, message).catch(error => console.error('❌ Code thread reply failed:', error.message));
  });
}

async function onThreadReply(client, message) {
  if (message.author.bot || !message.guild || !message.reference?.messageId) return;
  const session = assistant.sessionFor(message.reference.messageId);
  if (!session) return;

  if (message.author.id !== session.userId) {
    await message.reply({
      components: [panel(`- ${EMOJIS.warn} **Someone else's code thread**\n> This answer belongs to another user. Start your own with \`${config.prefix}code\`.`, 0xFEE75C)],
      flags: V2, allowedMentions: { parse: [] }
    }).catch(() => {});
    return;
  }

  const followUp = message.content.trim();
  if (!followUp) return;

  const enhance = settings.promptEnhancing(message.guild.id);
  const run = newRun(client, message, `(follow-up) ${followUp}`, enhance);
  if (!checkCooldown(message)) {
    await fail(run, 'cooldown', 'Follow-up sent too quickly');
    return;
  }

  assistant.forget(message.reference.messageId);
  await answerTurn(run, {
    userPrompt: followUp,
    fileMode: wantsFile(followUp),
    requestedName: session.requestedName,
    history: session.history,
    hadContext: true
  });
}

// Returns true when the user may ask now; otherwise tells them to wait
function checkCooldown(message) {
  const wait = (cooldowns.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
  if (wait > 0) {
    message.reply({
      components: [errorPanel('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)],
      flags: V2, allowedMentions: { parse: [] }
    }).catch(() => {});
    return false;
  }
  cooldowns.set(message.author.id, Date.now());
  return true;
}

// !code prompt enhancing <enable|disable|true|false>
async function handleSetting(client, message, rest) {
  const run = newRun(client, message, `prompt enhancing ${rest.join(' ')}`, false);

  if (!message.guild) {
    await fail(run, 'settings', 'Used outside a server');
    return message.reply({ components: [errorPanel('Server only', 'Prompt enhancing is set per server.')], flags: V2, allowedMentions: { parse: [] } });
  }
  if (!message.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
    await fail(run, 'settings', 'No Manage Server permission');
    return message.reply({ components: [errorPanel('Permission required', 'You need the Manage Server permission to change this.')], flags: V2, allowedMentions: { parse: [] } });
  }

  const value = String(rest[0] || '').toLowerCase();
  const on = ['enable', 'enabled', 'on', 'true', 'yes'];
  const off = ['disable', 'disabled', 'off', 'false', 'no'];

  if (!value) {
    const current = settings.promptEnhancing(message.guild.id) ? `${EMOJIS.tick} enabled` : `${EMOJIS.cross} disabled`;
    return message.reply({
      components: [panel(
        `- ${EMOJIS.dev} **Prompt enhancing**\n> Status: ${current}\n` +
        `> \`${config.prefix}code prompt enhancing enable\` or \`disable\``)],
      flags: V2, allowedMentions: { parse: [] }
    });
  }

  if (!on.includes(value) && !off.includes(value)) {
    await fail(run, 'settings', `Unknown value "${value}"`);
    return message.reply({
      components: [errorPanel('Unknown value', `Use \`${config.prefix}code prompt enhancing enable\` or \`disable\`.`)],
      flags: V2, allowedMentions: { parse: [] }
    });
  }

  const enable = on.includes(value);
  settings.setPromptEnhancing(message.guild.id, enable);
  return message.reply({
    components: [panel(
      `- ${EMOJIS.tick} **Prompt enhancing ${enable ? 'enabled' : 'disabled'}**\n` +
      `> ${enable ? 'Requests are expanded with layout, UI and UX detail before the answer is written.' : 'Requests are answered as written, still with high-quality layout.'}`, 0x57F287)],
    flags: V2, allowedMentions: { parse: [] }
  });
}

module.exports = {
  name: 'code',
  aliases: [],
  async execute(message, args, client) {
    attachThreadListener(client);
    const command = `${config.prefix}code ${args.join(' ')}`.trim();

    try {
      if ((args[0] || '').toLowerCase() === 'prompt' && (args[1] || '').toLowerCase() === 'enhancing') {
        return await handleSetting(client, message, args.slice(2));
      }

      // Optional first word: file=name.ext
      let requestedName = null;
      let rest = [...args];
      if (rest[0] && /^file=/i.test(rest[0])) {
        requestedName = rest[0].slice(5);
        rest = rest.slice(1);
      }

      const enhance = message.guild ? settings.promptEnhancing(message.guild.id) : false;
      const run = newRun(client, message, command, enhance);

      if (requestedName !== null && !cleanName(requestedName)) {
        await fail(run, 'input', `Invalid file name "${requestedName}"`);
        return message.reply({
          components: [errorPanel('Invalid file name', 'Use letters, numbers, dots, dashes or underscores, for example `file=sorter.js`.')],
          flags: V2, allowedMentions: { parse: [] }
        });
      }

      const question = rest.join(' ').trim();
      const replied = message.reference?.messageId
        ? await message.channel.messages.fetch(message.reference.messageId).catch(() => null)
        : null;

      if (!question && !replied?.content) {
        return message.reply({
          components: [panel(
            `- ${EMOJIS.dev} **Code help usage**\n` +
            `> \`${config.prefix}code <request>\` — e.g. \`${config.prefix}code make a landing page for a coffee shop\`\n` +
            `> \`${config.prefix}code file=app.py <request>\` — names the file, and attaches it\n` +
            `> Add the word **file** to get the answer as a file\n` +
            `> Reply to an answer to continue your own thread\n` +
            `> \`${config.prefix}code prompt enhancing enable\` — expands requests with extra detail`)],
          flags: V2, allowedMentions: { parse: [] }
        });
      }

      if (!checkCooldown(message)) {
        await fail(run, 'cooldown', 'Request sent too quickly');
        return;
      }

      const userPrompt = [question, replied?.content ? `\n\nContext from the replied message:\n${replied.content}` : ''].join('');
      await answerTurn(run, {
        userPrompt,
        fileMode: requestedName !== null || wantsFile(question),
        requestedName,
        history: [],
        hadContext: Boolean(replied?.content)
      });
    } catch (error) {
      console.error('❌ !code failed unexpectedly:', error);
      const run = newRun(client, message, command, false);
      await fail(run, 'unexpected', error.message);
      await message.reply({ components: [errorPanel('Something went wrong', 'The owner has been sent the details.')], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
    }
  }
};
