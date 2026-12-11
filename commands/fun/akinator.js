'use strict';
const fs = require('fs');
const path = require('path');
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder,
  MediaGalleryItemBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, TextDisplayBuilder
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { CHARACTERS } = require('../../utils/akinatorData');
const store = require('../../utils/akinatorStore');
const { groqJson } = require('../../utils/groqClient');
const { questionsFor } = require('../../utils/akinatorQuestions');

const V2 = MessageFlags.IsComponentsV2;
const NO_MENTIONS = { parse: [] };
const IDLE_MS = 2 * 60 * 1000;
const COOLDOWN_MS = 10 * 1000;
const GIVE_UP_AFTER = 30;
const IMAGE_PATH = path.join(__dirname, '..', '..', 'assets', 'akinator', 'akinator.png');
const hasAkinatorImage = fs.existsSync(IMAGE_PATH);

const activeGames = new Map();
const lastStart = new Map();

const ANSWERS = {
  yes: { label: 'Yes', value: 'yes', style: ButtonStyle.Success },
  probably: { label: 'Probably', value: 'probably', style: ButtonStyle.Primary },
  dontknow: { label: "Don't know", value: 'dontknow', style: ButtonStyle.Secondary },
  probablynot: { label: 'Probably not', value: 'probably not', style: ButtonStyle.Primary },
  no: { label: 'No', value: 'no', style: ButtonStyle.Danger }
};

// The built-in names for each kind, plus the names the bot has learned
function knownNames(kind) {
  const built = CHARACTERS.filter(([, k]) => k === kind).map(([n]) => n);
  const learned = store.learned().filter(c => c.kind === kind).map(c => c.name);
  return [...built, ...learned];
}

const errorPanel = (reason, detail) =>
  new ContainerBuilder().setAccentColor(0xED4245).addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''))
  );

function panel(text, rows, imageUrl = null) {
  const container = new ContainerBuilder().setAccentColor(config.embedColor);
  if (imageUrl) {
    container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(imageUrl)));
  } else if (hasAkinatorImage) {
    container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://akinator.png')));
  }
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
  for (const row of rows) container.addActionRowComponents(row);
  return container;
}

const POSE_FILES = {
  thinking: 'akinator_1.png', questioning: 'akinator_2.png', determined: 'akinator_3.png',
  stuck: 'akinator_4.png', concentrating: 'akinator_6.png', happy: 'akinator_7.png', confident: 'akinator_9.png',
  proud: 'akinator_10.png', pointing: 'akinator_11.png', sure: 'akinator_12.png',
  busy: 'akinator_13.png', surprised: 'akinator_14.png', shocked: 'akinator_15.png'
};

// The pose file for a mood. Falls back to the default Akinator image, then to no image.
function poseFile(pose) {
  const dir = path.join(__dirname, '..', '..', 'assets', 'akinator');
  const chosen = path.join(dir, POSE_FILES[pose] || POSE_FILES.thinking);
  if (fs.existsSync(chosen)) return chosen;
  return hasAkinatorImage ? IMAGE_PATH : null;
}

function payload(container, pose = 'thinking') {
  const file = poseFile(pose);
  const files = file ? [new AttachmentBuilder(file, { name: 'akinator.png' })] : [];
  return { components: [container], flags: V2, allowedMentions: NO_MENTIONS, files };
}

// Image of a guessed name from Wikipedia (free, no key). Returns null if there is none.
async function wikiImage(name) {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(name)}&prop=pageimages&format=json&pithumbsize=512&redirects=1`;
    const res = await fetch(url, { headers: { 'User-Agent': 'mega-bot (discord.js)' } });
    if (!res.ok) return null;
    const data = await res.json();
    const page = Object.values(data.query?.pages || {})[0];
    return page?.thumbnail?.source || null;
  } catch (error) {
    return null;
  }
}

// Shuffles a copy of a list
function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// One AI turn. The AI picks a question by number from a list of questions not asked yet, or makes the guess.
// The code never repeats a question. If the AI fails, the bot picks an unasked question itself.
async function chooseTurn(category, history, guessed) {
  const asked = new Set(history.map(h => h.q));
  const unasked = questionsFor(category).filter(q => !asked.has(q));
  const offer = shuffled(unasked).slice(0, 25);
  const log = history.map(h => `- ${h.q} -> ${h.a}`).join('\n') || '(none yet)';
  const avoid = guessed.length ? `\nDo not guess these: ${guessed.join(', ')}.` : '';
  const numbered = offer.map((q, i) => `${i + 1}. ${q}`).join('\n');
  const system =
    `You are Akinator playing a guessing game. The player is thinking of one ${category}. ` +
    `Choose the question number from the list that best narrows it down, using the answers so far. ` +
    `When you are confident, guess the single most likely ${category} instead. ` +
    `Also pick the pose that matches your mood: \"thinking\", \"questioning\", \"determined\", \"stuck\", \"concentrating\", \"happy\", \"confident\", \"proud\", \"pointing\", \"sure\", \"busy\", \"surprised\" or \"shocked\". ` +
    `Reply with JSON only: {\"action\":\"ask\",\"number\":1,\"pose\":\"...\"} or {\"action\":\"guess\",\"name\":\"...\",\"pose\":\"...\"}.`;
  try {
    const reply = await groqJson([
      { role: 'system', content: system },
      { role: 'user', content: `Answers so far:\n${log}${avoid}\n\nQuestions you can ask:\n${numbered}` }
    ]);
    const pose = Object.keys(POSE_FILES).includes(reply.pose) ? reply.pose : 'thinking';
    if (reply.action === 'guess' && typeof reply.name === 'string' && reply.name.trim()) {
      return { kind: 'guess', name: reply.name.trim().slice(0, 60), pose };
    }
    if (reply.action === 'ask') {
      const n = parseInt(reply.number, 10);
      if (n >= 1 && n <= offer.length) return { kind: 'ask', question: offer[n - 1], pose };
      if (offer.length) return { kind: 'ask', question: offer[0], pose };
    }
  } catch (error) {
    console.error('❌ Akinator AI turn failed:', error.message);
  }
  const fallback = shuffled(unasked)[0] || 'Is it alive?';
  return { kind: 'ask', question: fallback, pose: 'thinking' };
}

// Records a name the bot did not know, so it is in the list next time
function ensureKnown(name, category) {
  const key = name.trim().toLowerCase();
  const built = CHARACTERS.some(([n]) => n.toLowerCase() === key);
  if (!built) store.addName(name, category);
}

const answerRows = id => [
  new ActionRowBuilder().addComponents(
    ...['yes', 'probably', 'dontknow'].map(k => new ButtonBuilder().setCustomId(`ak_${k}:${id}`).setLabel(ANSWERS[k].label).setStyle(ANSWERS[k].style))
  ),
  new ActionRowBuilder().addComponents(
    ...['probablynot', 'no'].map(k => new ButtonBuilder().setCustomId(`ak_${k}:${id}`).setLabel(ANSWERS[k].label).setStyle(ANSWERS[k].style))
  ),
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ak_prev:${id}`).setLabel('Previous').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ak_end:${id}`).setLabel('End').setStyle(ButtonStyle.Danger)
  )
];
const guessRow = id => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`ak_again:${id}`).setLabel('Try again').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId(`ak_tell:${id}`).setLabel('Tell answer').setStyle(ButtonStyle.Primary)
);
const tellRow = id => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`ak_tell:${id}`).setLabel('Tell answer').setStyle(ButtonStyle.Primary)
);

async function askForName(interaction, game) {
  const modal = new ModalBuilder()
    .setCustomId(`ak_form:${game.id}`)
    .setTitle('Who was it?')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('name').setLabel('Name of the character, animal or object').setStyle(TextInputStyle.Short).setMinLength(2).setMaxLength(60).setRequired(true)
      )
    );
  await interaction.showModal(modal);
  const submit = await interaction.awaitModalSubmit({ time: IDLE_MS, filter: i => i.user.id === game.userId }).catch(() => null);
  if (!submit) return null;
  return { submit, typed: submit.fields.getTextInputValue('name').trim() };
}

// Runs one turn: shows "thinking", asks the AI, then shows the question, the guess, or the give-up panel
async function runTurn(game, sent, interaction) {
  if (interaction) await interaction.update(payload(panel(`- ${EMOJIS.dev} **Akinator is thinking…**`, []), 'thinking')).catch(() => {});
  else await sent.edit(payload(panel(`- ${EMOJIS.dev} **Akinator is thinking…**`, []), 'thinking')).catch(() => {});

  if (game.history.length >= GIVE_UP_AFTER) {
    game.stage = 'giveup';
    return sent.edit(payload(panel(`- ${EMOJIS.dev} **I give up**\n> Tell me who it was, and I'll learn it.`, [tellRow(game.id)]), 'stuck')).catch(() => {});
  }

  const turn = await chooseTurn(game.category, game.history, game.guessed);
  if (turn.kind === 'guess') {
    game.stage = 'guess';
    game.currentGuess = turn.name;
    game.guessed.push(turn.name);
    const imageUrl = await wikiImage(turn.name);
    return sent.edit(payload(panel(`- ${EMOJIS.dev} **I think it's ${turn.name}.**\n> Question ${game.history.length}`, [guessRow(game.id)], imageUrl), turn.pose)).catch(() => {});
  }

  game.stage = 'question';
  game.currentText = turn.question;
  game.pose = turn.pose;
  return sent.edit(payload(panel(`- ${EMOJIS.dev} **Question ${game.history.length + 1}**\n> ${turn.question}`, answerRows(game.id)), turn.pose)).catch(() => {});
}

async function runGame(game, sent) {
  const collector = sent.createMessageComponentCollector({ filter: i => i.user.id === game.userId, idle: IDLE_MS });
  collector.on('collect', async interaction => {
    const action = interaction.customId.split(':')[0];

    if (action === 'ak_tell') {
      const result = await askForName(interaction, game).catch(() => null);
      if (!result) return;
      const { submit, typed } = result;
      if (game.stage === 'guess' && game.currentGuess && typed.toLowerCase() === game.currentGuess.toLowerCase()) {
        store.addCorrect(game.guildId, game.currentGuess);
        await submit.update(payload(panel(`- ${EMOJIS.tick} **I got it!**\n> It was **${game.currentGuess}**.`, []))).catch(() => {});
      } else {
        ensureKnown(typed, game.category);
        await submit.update(payload(panel(`- ${EMOJIS.tick} **Thanks!**\n> I've learned **${typed}** for next time.`, []))).catch(() => {});
      }
      game.finished = true;
      collector.stop('done');
      return;
    }

    if (action === 'ak_end') {
      game.finished = true;
      collector.stop('done');
      await interaction.update(payload(panel(`- ${EMOJIS.dev} **Game ended**\n> You ended the game.`, []))).catch(() => {});
      return;
    }

    if (action === 'ak_prev') {
      if (game.stage !== 'question' || game.history.length === 0) {
        await interaction.reply({ content: 'There is no previous question to go back to.', flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      const last = game.history.pop();
      game.currentText = last.q;
      await interaction.update(payload(panel(`- ${EMOJIS.dev} **Question ${game.history.length + 1}**\n> ${game.currentText}`, answerRows(game.id)), game.pose)).catch(() => {});
      return;
    }

    if (action === 'ak_again') {
      await runTurn(game, sent, interaction);
      return;
    }

    const key = action.replace('ak_', '');
    if (ANSWERS[key] && game.stage === 'question') {
      game.history.push({ q: game.currentText, a: ANSWERS[key].value });
      await runTurn(game, sent, interaction);
    }
  });

  collector.on('end', async (_, reason) => {
    activeGames.delete(game.userId);
    if (game.finished) return;
    const text = reason === 'idle'
      ? `- ${EMOJIS.dev} **Game ended**\n> No answer for 2 minutes.`
      : `- ${EMOJIS.dev} **Game ended**`;
    await sent.edit(payload(panel(text, []))).catch(() => {});
  });
}

async function startGame(message) {
  const id = message.id;
  const game = { id, userId: message.author.id, guildId: message.guild.id, category: null, history: [], guessed: [], stage: 'category', currentText: null, currentGuess: null, finished: false };
  activeGames.set(game.userId, game);
  lastStart.set(game.userId, Date.now());

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ak_cat_animal:${id}`).setLabel('Animal').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`ak_cat_object:${id}`).setLabel('Object').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`ak_cat_character:${id}`).setLabel('Character').setStyle(ButtonStyle.Primary)
  );
  const sent = await message.reply(payload(panel(`- ${EMOJIS.dev} **Think of something.**\n> Is it an animal, an object, or a character?`, [row])));

  const collector = sent.createMessageComponentCollector({ filter: i => i.user.id === game.userId, idle: IDLE_MS, max: 1 });
  collector.on('collect', async interaction => {
    game.category = interaction.customId.split(':')[0].replace('ak_cat_', '');
    game.stage = 'question';
    await runTurn(game, sent, interaction);
    runGame(game, sent);
  });
  collector.on('end', collected => {
    if (collected.size === 0) {
      activeGames.delete(game.userId);
      sent.edit(payload(panel(`- ${EMOJIS.dev} **Game ended**\n> No answer for 2 minutes.`, []))).catch(() => {});
    }
  });
}

module.exports = {
  name: 'akinator',
  aliases: [],
  chooseTurn,
  knownNames,
  ANSWERS,
  async execute(message, args) {
    if (!message.guild) {
      return message.reply({ components: [errorPanel('Server only', 'Akinator works in a server.')], flags: V2, allowedMentions: NO_MENTIONS });
    }

    if ((args[0] || '').toLowerCase() === 'leaderboard') {
      const board = store.leaderboard(message.guild.id);
      const top = Object.entries(board.names).sort((a, b) => b[1] - a[1]).slice(0, 5)
        .map(([name, count], i) => `> ${i + 1}. ${name} · ${count}`).join('\n') || '> No correct guesses yet.';
      return message.reply(payload(panel(`- ${EMOJIS.dev} **Akinator leaderboard**\n> Correct guesses in this server: **${board.total}**\n${top}`, [])));
    }

    const pending = activeGames.get(message.author.id);
    if (pending && !pending.finished) {
      const choice = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ak_continue:${message.id}`).setLabel('Continue').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`ak_new:${message.id}`).setLabel('New game').setStyle(ButtonStyle.Danger)
      );
      const sent = await message.reply(payload(panel(`- ${EMOJIS.dev} **One game is pending**\n> Continue your game, or start a new one.`, [choice])));
      const collector = sent.createMessageComponentCollector({ filter: i => i.user.id === message.author.id, max: 1, time: IDLE_MS });
      collector.on('collect', async interaction => {
        if (interaction.customId.startsWith('ak_continue')) {
          await interaction.update(payload(panel(`- ${EMOJIS.dev} **Game resumed**\n> Use the buttons on your game message.`, []))).catch(() => {});
          return;
        }
        pending.finished = true;
        activeGames.delete(message.author.id);
        await interaction.update(payload(panel(`- ${EMOJIS.dev} **Previous game ended**\n> Starting a new game.`, []))).catch(() => {});
        await startGame(message);
      });
      return;
    }

    const wait = (lastStart.get(message.author.id) || 0) + COOLDOWN_MS - Date.now();
    if (wait > 0) {
      return message.reply({ components: [errorPanel('Slow down', `Try again in ${Math.ceil(wait / 1000)} second(s).`)], flags: V2, allowedMentions: NO_MENTIONS });
    }
    return startGame(message);
  }
};
