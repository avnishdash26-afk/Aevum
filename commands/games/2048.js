const fs = require('fs');
const path = require('path');
const { createCanvas } = require('canvas');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, MessageFlags,
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

const DATA_PATH = path.join(__dirname, '..', '..', 'database', 'game2048.json');
const activeGames = new Map(); // userId -> true (one game per user)

function loadScores() {
  try {
    if (!fs.existsSync(DATA_PATH)) { fs.writeFileSync(DATA_PATH, '{}'); return {}; }
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (e) { return {}; }
}
function saveScores(d) { try { fs.writeFileSync(DATA_PATH, JSON.stringify(d, null, 2)); } catch (e) {} }
function getBest(uid) { return loadScores()[uid] || 0; }
function setBest(uid, score) { const d = loadScores(); if (score > (d[uid] || 0)) { d[uid] = score; saveScores(d); } }

// LOGIC START
function emptyBoard() { return Array.from({ length: 4 }, () => [0, 0, 0, 0]); }

function addRandomTile(board) {
  const empty = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (board[r][c] === 0) empty.push([r, c]);
  if (empty.length === 0) return;
  const [r, c] = empty[Math.floor(Math.random() * empty.length)];
  board[r][c] = Math.random() < 0.9 ? 2 : 4;
}

function slideRowLeft(row) {
  const tiles = row.filter(v => v !== 0);
  let gained = 0;
  for (let i = 0; i < tiles.length - 1; i++) {
    if (tiles[i] === tiles[i + 1]) { tiles[i] *= 2; gained += tiles[i]; tiles.splice(i + 1, 1); }
  }
  while (tiles.length < 4) tiles.push(0);
  return { row: tiles, gained };
}

function reverseRows(b) { return b.map(r => [...r].reverse()); }
function transpose(b) { return b[0].map((_, c) => b.map(r => r[c])); }

function move(board, dir) {
  let b = board.map(r => [...r]);
  if (dir === 'right') b = reverseRows(b);
  if (dir === 'up') b = transpose(b);
  if (dir === 'down') b = reverseRows(transpose(b));
  let gained = 0;
  b = b.map(r => { const res = slideRowLeft(r); gained += res.gained; return res.row; });
  if (dir === 'right') b = reverseRows(b);
  if (dir === 'up') b = transpose(b);
  if (dir === 'down') b = transpose(reverseRows(b));
  const moved = JSON.stringify(b) !== JSON.stringify(board);
  return { board: b, gained, moved };
}

function hasMoves(board) {
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    if (board[r][c] === 0) return true;
    if (c < 3 && board[r][c] === board[r][c + 1]) return true;
    if (r < 3 && board[r][c] === board[r + 1][c]) return true;
  }
  return false;
}

function maxTile(board) { return Math.max(...board.flat()); }
// LOGIC END

// Real 2048 tile colors; anything above 2048 uses the dark tile like the original game
const TILE_COLORS = {
  2: ['#eee4da', '#776e65'], 4: ['#ede0c8', '#776e65'], 8: ['#f2b179', '#f9f6f2'],
  16: ['#f59563', '#f9f6f2'], 32: ['#f67c5f', '#f9f6f2'], 64: ['#f65e3b', '#f9f6f2'],
  128: ['#edcf72', '#f9f6f2'], 256: ['#edcc61', '#f9f6f2'], 512: ['#edc850', '#f9f6f2'],
  1024: ['#edc53f', '#f9f6f2'], 2048: ['#edc22e', '#f9f6f2'],
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBoard(board) {
  const tile = 100, gap = 12, size = tile * 4 + gap * 5;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#bbada0';
  roundRect(ctx, 0, 0, size, size, 12); ctx.fill();

  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    const x = gap + c * (tile + gap), y = gap + r * (tile + gap), v = board[r][c];
    const [bg, fg] = v === 0 ? ['#cdc1b4', '#776e65'] : (TILE_COLORS[v] || ['#3c3a32', '#f9f6f2']);
    ctx.fillStyle = bg;
    roundRect(ctx, x, y, tile, tile, 8); ctx.fill();
    if (v !== 0) {
      const len = String(v).length;
      const fontSize = len <= 2 ? 52 : len === 3 ? 44 : len === 4 ? 36 : len === 5 ? 28 : 22;
      ctx.fillStyle = fg;
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(v), x + tile / 2, y + tile / 2 + 2);
    }
  }
  return canvas.toBuffer('image/png');
}

function newGame(uid) {
  const board = emptyBoard();
  addRandomTile(board); addRandomTile(board);
  return { board, score: 0, moves: 0, state: 'playing', wonShown: false, uid };
}

function arrowRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('g2048_left').setLabel('⬅️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('g2048_up').setLabel('⬆️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('g2048_down').setLabel('⬇️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('g2048_right').setLabel('➡️').setStyle(ButtonStyle.Primary),
  );
}

function render(game, note) {
  const best = Math.max(getBest(game.uid), game.score);
  const imgName = `board-${game.moves}-${Date.now()}.png`;
  const attachment = new AttachmentBuilder(drawBoard(game.board), { name: imgName });

  let statusLine = '';
  if (note) statusLine = `\n${note}`;

  const container = new ContainerBuilder()
    .setAccentColor(0xedc22e)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`- ${EMOJIS.crown} **2048**${statusLine}`))
    .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${imgName}`)))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `- ${EMOJIS.star} **Score:** ${game.score}\n` +
      `- ${EMOJIS.crown} **Best:** ${best}\n` +
      `- ${EMOJIS.arrow} **Moves:** ${game.moves}`
    ));

  if (game.state === 'playing') {
    container.addActionRowComponents(arrowRow()).addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('g2048_restart').setLabel('Restart').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('g2048_end').setLabel('End Game').setStyle(ButtonStyle.Danger),
    ));
  } else if (game.state === 'won') {
    container.addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('g2048_keep').setLabel('Keep Playing').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('g2048_end').setLabel('End Game').setStyle(ButtonStyle.Danger),
    ));
  } else if (game.state === 'confirm') {
    container.addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('g2048_restart_yes').setLabel('Yes, restart').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('g2048_restart_no').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    ));
  }
  return { container, attachment };
}

function errorLine(text) { return `${EMOJIS.cross} | ${text}`; }

function usagePanel() {
  return new ContainerBuilder().setAccentColor(config.embedColor)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `- ${EMOJIS.crown} **2048 Command Usage**\n\n` +
      `${EMOJIS.arrow} **Basic Commands:**\n` +
      `> \`${config.prefix}2048\` - Start a new game\n` +
      `> \`${config.prefix}2048 lb\` - Show the best-score leaderboard`
    ));
}

async function showLeaderboard(message) {
  const scores = loadScores();
  const top = Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (top.length === 0) { await message.reply(errorLine('No scores recorded yet. Play a game first!')); return; }
  const lines = top.map(([id, s], i) => `- ${EMOJIS.star} **${i + 1}.** <@${id}> — \`${s}\``).join('\n');
  const container = new ContainerBuilder().setAccentColor(0xedc22e)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`- ${EMOJIS.crown} **2048 Leaderboard**\n${lines}`));
  await message.reply({ components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
}

module.exports = {
  name: '2048',
  aliases: [],
  async execute(message, args) {
    const sub = args[0]?.toLowerCase();

    if (sub === 'lb' || sub === 'leaderboard') return showLeaderboard(message);

    if (sub) {
      await message.reply({ components: [usagePanel()], flags: MessageFlags.IsComponentsV2 });
      return;
    }

    const uid = message.author.id;
    if (activeGames.has(uid)) {
      await message.reply(errorLine('You already have a 2048 game running. Finish or end it first.'));
      return;
    }

    activeGames.set(uid, true);
    let game = newGame(uid);
    let { container, attachment } = render(game);
    const sent = await message.reply({ components: [container], files: [attachment], flags: MessageFlags.IsComponentsV2 });

    const collector = sent.createMessageComponentCollector({ idle: 60000 });

    async function refresh(interaction, note) {
      const r = render(game, note);
      await interaction.update({ components: [r.container], files: [r.attachment], attachments: [], flags: MessageFlags.IsComponentsV2 });
    }

    collector.on('collect', async interaction => {
      if (interaction.user.id !== uid) {
        await interaction.reply({ content: errorLine("This isn't your game. Start your own with `" + config.prefix + "2048`."), ephemeral: true });
        return;
      }

      const id = interaction.customId;

      if (['g2048_left', 'g2048_right', 'g2048_up', 'g2048_down'].includes(id) && game.state === 'playing') {
        const dir = id.replace('g2048_', '');
        const result = move(game.board, dir);
        if (!result.moved) {
          await interaction.reply({ content: errorLine("That move doesn't change the board. Try another direction."), ephemeral: true });
          return;
        }
        game.board = result.board;
        game.score += result.gained;
        game.moves += 1;
        addRandomTile(game.board);
        setBest(uid, game.score);

        if (!game.wonShown && maxTile(game.board) >= 2048) {
          game.wonShown = true;
          game.state = 'won';
          await refresh(interaction, `\n${EMOJIS.tick} **You reached 2048!** Keep going for a higher score?`);
          return;
        }

        if (!hasMoves(game.board)) {
          game.state = 'over';
          setBest(uid, game.score);
          activeGames.delete(uid);
          collector.stop('over');
          await refresh(interaction, `\n${EMOJIS.cross} **Game over!** No moves left.`);
          return;
        }

        await refresh(interaction);
        return;
      }

      if (id === 'g2048_keep') { game.state = 'playing'; await refresh(interaction); return; }

      if (id === 'g2048_restart') {
        game.state = 'confirm';
        await refresh(interaction, `\n${EMOJIS.warn} **Are you sure you want to restart?** Your current progress will be lost.`);
        return;
      }
      if (id === 'g2048_restart_no') { game.state = 'playing'; await refresh(interaction); return; }
      if (id === 'g2048_restart_yes') { setBest(uid, game.score); game = newGame(uid); await refresh(interaction, `\n${EMOJIS.tick} **New game started!**`); return; }

      if (id === 'g2048_end') {
        game.state = 'over';
        setBest(uid, game.score);
        activeGames.delete(uid);
        collector.stop('ended');
        await refresh(interaction, `\n${EMOJIS.tick} **Game ended.** Final score: ${game.score}`);
      }
    });

    collector.on('end', async (collected, reason) => {
      activeGames.delete(uid);
      setBest(uid, game.score);
      if (reason === 'over' || reason === 'ended') return;
      game.state = 'over';
      const r = render(game, `\n${EMOJIS.clock} **Game ended due to inactivity.**`);
      await sent.edit({ components: [r.container], files: [r.attachment], attachments: [], flags: MessageFlags.IsComponentsV2 }).catch(() => {});
    });
  },
};
