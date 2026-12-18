const fs = require('fs');
const path = require('path');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, MessageFlags,
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');

// Add tttX / tttO (and optionally tttEmpty) to utils/emojis.js for custom board marks.
// Custom emojis only render if the bot is in the server that owns them; unicode fallback used until then.
const X_MARK = EMOJIS.tttX || '✖️';
const O_MARK = EMOJIS.tttO || '⭕';
const EMPTY_MARK = EMOJIS.tttEmpty || '⬛';

function toButtonEmoji(str) {
  const m = /^<(a?):([A-Za-z0-9_]+):(\d+)>$/.exec(str);
  return m ? { id: m[3], name: m[2], animated: m[1] === 'a' } : str;
}
const X_BTN = toButtonEmoji(X_MARK);
const O_BTN = toButtonEmoji(O_MARK);

const TURN_MS = 45000;
const CHALLENGE_MS = 60000;
const GAME_MS = 20 * 60000;
const REMATCH_MS = 60000;
const EPHEMERAL = MessageFlags.Ephemeral;
const V2 = MessageFlags.IsComponentsV2;

// LOGIC START
const WIN_LENGTH = { 3: 3, 4: 4, 5: 4 };
const lineCache = {};

function getLines(n) {
  if (lineCache[n]) return lineCache[n];
  const k = WIN_LENGTH[n];
  const lines = [];
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) for (const [dr, dc] of dirs) {
    const er = r + dr * (k - 1), ec = c + dc * (k - 1);
    if (er < 0 || er >= n || ec < 0 || ec >= n) continue;
    const line = [];
    for (let i = 0; i < k; i++) line.push((r + dr * i) * n + (c + dc * i));
    lines.push(line);
  }
  lineCache[n] = lines;
  return lines;
}

function checkWinner(board, lines) {
  for (const line of lines) {
    const m = board[line[0]];
    if (m && line.every(i => board[i] === m)) return { mark: m, line };
  }
  return null;
}

function emptyCells(board) {
  const out = [];
  board.forEach((v, i) => { if (!v) out.push(i); });
  return out;
}

function evaluate(board, lines, me) {
  const opp = me === 'X' ? 'O' : 'X';
  let score = 0;
  for (const line of lines) {
    let a = 0, b = 0;
    for (const i of line) { if (board[i] === me) a++; else if (board[i] === opp) b++; }
    if (a && b) continue;
    if (a) score += Math.pow(10, a); else if (b) score -= Math.pow(10, b);
  }
  return score;
}

function minimax(board, lines, turn, me, depth, alpha, beta, order) {
  const w = checkWinner(board, lines);
  if (w) return w.mark === me ? 10000 + depth : -10000 - depth;
  const cells = emptyCells(board);
  if (!cells.length) return 0;
  if (depth === 0) return evaluate(board, lines, me);
  cells.sort((a, b) => order[a] - order[b]);
  const maximizing = turn === me;
  const next = turn === 'X' ? 'O' : 'X';
  let best = maximizing ? -Infinity : Infinity;
  for (const i of cells) {
    board[i] = turn;
    const v = minimax(board, lines, next, me, depth - 1, alpha, beta, order);
    board[i] = null;
    if (maximizing) { if (v > best) best = v; if (best > alpha) alpha = best; }
    else { if (v < best) best = v; if (best < beta) beta = best; }
    if (beta <= alpha) break;
  }
  return best;
}

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function aiMove(board, lines, mark, difficulty, n) {
  const cells = emptyCells(board);
  const opp = mark === 'X' ? 'O' : 'X';
  const findWin = m => {
    for (const i of cells) { board[i] = m; const w = checkWinner(board, lines); board[i] = null; if (w) return i; }
    return null;
  };
  const center = (n - 1) / 2;
  const order = board.map((_, i) => Math.abs(Math.floor(i / n) - center) + Math.abs((i % n) - center));

  if (difficulty === 'easy') {
    if (Math.random() < 0.25) { const w = findWin(mark); if (w !== null) return w; }
    return pick(cells);
  }
  const win = findWin(mark);
  if (win !== null) return win;
  if (difficulty === 'medium') {
    if (Math.random() < 0.85) { const block = findWin(opp); if (block !== null) return block; }
    const best = Math.min(...cells.map(i => order[i]));
    return Math.random() < 0.6 ? pick(cells.filter(i => order[i] === best)) : pick(cells);
  }
  const block = findWin(opp);
  if (block !== null) return block;
  if (cells.length === n * n && n > 3) return pick(cells.filter(i => order[i] <= 1));
  const depth = n === 3 ? 9 : n === 4 ? 3 : 2;
  let bestScore = -Infinity, bestMoves = [];
  for (const i of cells) {
    board[i] = mark;
    const v = minimax(board, lines, opp, mark, depth - 1, -Infinity, Infinity, order);
    board[i] = null;
    if (v > bestScore) { bestScore = v; bestMoves = [i]; } else if (v === bestScore) bestMoves.push(i);
  }
  return pick(bestMoves);
}

function applyMove(game, idx) {
  const mark = game.turn;
  game.board[idx] = mark;
  game.moves.push({ m: mark, i: idx });
  game.lastMove = idx;
  const w = checkWinner(game.board, game.lines);
  if (w) { game.winLine = w.line; return { end: true, winner: mark }; }
  if (game.board.every(Boolean)) return { end: true, winner: null };
  game.turn = mark === 'X' ? 'O' : 'X';
  return { end: false };
}

function eloDelta(ra, rb, scoreA, K = 32) {
  const ea = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  return Math.round(K * (scoreA - ea));
}

// 18-tier rank ladder (6 names x 3 sub-tiers), ordered low to high
const RANKS = [
  { name: 'Bronze III', min: 0 }, { name: 'Bronze II', min: 600 }, { name: 'Bronze I', min: 750 },
  { name: 'Silver III', min: 900 }, { name: 'Silver II', min: 1000 }, { name: 'Silver I', min: 1100 },
  { name: 'Gold III', min: 1200 }, { name: 'Gold II', min: 1300 }, { name: 'Gold I', min: 1400 },
  { name: 'Platinum III', min: 1500 }, { name: 'Platinum II', min: 1600 }, { name: 'Platinum I', min: 1700 },
  { name: 'Diamond III', min: 1800 }, { name: 'Diamond II', min: 1900 }, { name: 'Diamond I', min: 2000 },
  { name: 'Master III', min: 2150 }, { name: 'Master II', min: 2300 }, { name: 'Master I', min: 2500 },
];

function getRank(rating) {
  let current = RANKS[0];
  for (const r of RANKS) if (rating >= r.min) current = r; else break;
  return current;
}
function getNextRank(rating) {
  for (const r of RANKS) if (rating < r.min) return r;
  return null;
}
function progressBar(rating) {
  const current = getRank(rating);
  const next = getNextRank(rating);
  if (!next) return '**MAX RANK**';
  const span = next.min - current.min;
  const done = Math.max(0, Math.min(10, Math.round(((rating - current.min) / span) * 10)));
  return '▰'.repeat(done) + '▱'.repeat(10 - done) + ` ${rating}/${next.min} to ${next.name}`;
}

function levelFromXp(xp) { return Math.floor(Math.sqrt(xp / 50)) + 1; }
// LOGIC END

// ============================================================
// DATA
// ============================================================
const DATA_PATH = path.join(__dirname, '..', '..', 'database', 'tttData.json');
let DATA = (() => {
  try {
    if (!fs.existsSync(DATA_PATH)) fs.writeFileSync(DATA_PATH, JSON.stringify({ players: {}, replays: {} }));
    const parsed = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8') || '{}');
    return { players: parsed.players || {}, replays: parsed.replays || {} };
  } catch (e) { return { players: {}, replays: {} }; }
})();
function persist() { try { fs.writeFileSync(DATA_PATH, JSON.stringify(DATA)); } catch (e) { console.error('TTT save failed:', e); } }

function getPlayer(id) {
  if (!DATA.players[id]) {
    DATA.players[id] = {
      rating: 1000, wins: 0, losses: 0, draws: 0, games: 0, streak: 0, bestStreak: 0, xp: 0,
      vsAi: { wins: 0, losses: 0, draws: 0 }, ranked: { wins: 0, losses: 0, draws: 0 },
      achievements: [], recent: [], h2h: {},
    };
  }
  return DATA.players[id];
}

const ACHIEVEMENTS = [
  { id: 'first_win', name: 'First Blood', check: p => p.wins >= 1 },
  { id: 'win10', name: 'Veteran', check: p => p.wins >= 10 },
  { id: 'win50', name: 'Champion', check: p => p.wins >= 50 },
  { id: 'streak3', name: 'On Fire', check: p => p.bestStreak >= 3 },
  { id: 'streak5', name: 'Unstoppable', check: p => p.bestStreak >= 5 },
  { id: 'streak10', name: 'Legend', check: p => p.bestStreak >= 10 },
  { id: 'machine', name: 'Machine Breaker', check: (p, c) => c.opp === 'AI' && c.game.difficulty === 'hard' && c.out === 'win' },
  { id: 'stalemate', name: 'Stalemate', check: (p, c) => c.opp === 'AI' && c.game.difficulty === 'hard' && c.out === 'draw' },
  { id: 'bigbrain', name: 'Big Brain', check: (p, c) => c.out === 'win' && c.game.size >= 4 },
  { id: 'speedrun', name: 'Speedrun', check: (p, c) => c.out === 'win' && c.game.size === 3 && c.game.moves.length <= 5 },
  { id: 'ranked', name: 'Ranked Debut', check: (p, c) => c.ranked && c.out === 'win' },
  { id: 'dedicated', name: 'Dedicated', check: p => p.games >= 100 },
  { id: 'rating2000', name: 'Diamond Reached', check: p => p.rating >= 2000 },
  { id: 'rating2500', name: 'Master Reached', check: p => p.rating >= 2500 },
];

function finish(game, winnerMark, reason) {
  game.status = 'over';
  game.result = { winner: winnerMark, reason };
  clearTimeout(game.timer);
  game.deadline = null;
  game.summary = [];
  const humans = [game.players.X, game.players.O].filter(id => id !== 'AI');
  const ranked = game.mode === 'ranked' && humans.length === 2;
  const outFor = mark => winnerMark === null ? 'draw' : winnerMark === mark ? 'win' : 'loss';

  let delta = 0;
  if (ranked) {
    const px = getPlayer(game.players.X), po = getPlayer(game.players.O);
    delta = eloDelta(px.rating, po.rating, winnerMark === null ? 0.5 : winnerMark === 'X' ? 1 : 0);
    px.rating += delta; po.rating -= delta;
    game.summary.push(`**Rating:** <@${game.players.X}> ${delta >= 0 ? '+' : ''}${delta} • <@${game.players.O}> ${-delta >= 0 ? '+' : ''}${-delta}`);
  }

  for (const mark of ['X', 'O']) {
    const id = game.players[mark];
    if (id === 'AI') continue;
    const p = getPlayer(id);
    const out = outFor(mark);
    const oppId = game.players[mark === 'X' ? 'O' : 'X'];
    p.games++;
    if (out === 'win') { p.wins++; p.streak++; if (p.streak > p.bestStreak) p.bestStreak = p.streak; }
    else if (out === 'loss') { p.losses++; p.streak = 0; } else p.draws++;
    const key = out === 'win' ? 'wins' : out === 'loss' ? 'losses' : 'draws';
    if (oppId === 'AI') p.vsAi[key]++;
    else { if (!p.h2h[oppId]) p.h2h[oppId] = { wins: 0, losses: 0, draws: 0 }; p.h2h[oppId][key]++; }
    if (ranked) p.ranked[key]++;
    const gain = out === 'win' ? (oppId === 'AI' ? 10 : 20) : out === 'draw' ? 8 : 5;
    p.xp += gain;
    p.recent.unshift({ opp: oppId, out, size: game.size, mode: game.mode, at: Date.now() });
    p.recent = p.recent.slice(0, 15);
    DATA.replays[id] = { size: game.size, players: game.players, moves: game.moves, winner: winnerMark, reason, at: Date.now() };
    for (const a of ACHIEVEMENTS) {
      if (!p.achievements.includes(a.id) && a.check(p, { out, game, opp: oppId, ranked })) {
        p.achievements.push(a.id);
        game.summary.push(`<@${id}> unlocked **${a.name}**`);
      }
    }
    game.summary.push(`<@${id}> +${gain} XP`);
  }
  persist();
}

// ============================================================
// RENDERING
// ============================================================
const err = text => `${EMOJIS.cross} | ${text}`;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const cellName = (i, n) => String.fromCharCode(65 + (i % n)) + (Math.floor(i / n) + 1);
const markEmoji = m => (m === 'X' ? X_MARK : O_MARK);
const nameOf = (game, id) => (id === 'AI' ? `AI (${cap(game.difficulty)})` : `<@${id}>`);

function createGame({ size, players, mode, difficulty }) {
  return {
    size, k: WIN_LENGTH[size], lines: getLines(size), board: Array(size * size).fill(null),
    players, turn: 'X', status: 'playing', mode, difficulty: difficulty || null,
    moves: [], lastMove: null, winLine: null, drawOffer: null, rematch: new Set(),
    result: null, timer: null, deadline: null, summary: [],
  };
}

function boardTextGrid(game) {
  const rows = [];
  for (let r = 0; r < game.size; r++) {
    const row = [];
    for (let c = 0; c < game.size; c++) {
      const v = game.board[r * game.size + c];
      row.push(v ? markEmoji(v) : EMPTY_MARK);
    }
    rows.push(row.join(''));
  }
  return rows.join('\n');
}

function boardRows(game, disabled) {
  const rows = [];
  for (let r = 0; r < game.size; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < game.size; c++) {
      const idx = r * game.size + c;
      const mark = game.board[idx];
      const btn = new ButtonBuilder().setCustomId(`ttt_cell_${idx}`);
      if (!mark) {
        btn.setLabel('\u200b').setStyle(ButtonStyle.Secondary).setDisabled(disabled);
      } else {
        const win = game.winLine && game.winLine.includes(idx);
        btn.setEmoji(mark === 'X' ? X_BTN : O_BTN)
          .setStyle(win ? ButtonStyle.Success : mark === 'X' ? ButtonStyle.Primary : ButtonStyle.Danger)
          .setDisabled(true);
      }
      row.addComponents(btn);
    }
    rows.push(row);
  }
  return rows;
}

// 5x5 uses a select menu instead of 25 buttons, so resign/draw/rematch controls still fit on the message
function cellSelectRow(game, disabled) {
  const empty = emptyCells(game.board);
  const menu = new StringSelectMenuBuilder()
    .setCustomId('ttt_move_select')
    .setPlaceholder(disabled ? 'Game over' : empty.length ? 'Choose your move...' : 'No moves left')
    .setDisabled(disabled || empty.length === 0)
    .addOptions(
      (empty.length ? empty : [0]).slice(0, 25).map(i => ({ label: cellName(i, game.size), value: String(i) }))
    );
  return new ActionRowBuilder().addComponents(menu);
}

function render(game, opts = {}) {
  const over = game.status === 'over';
  const spectating = !!opts.spectator;
  const modeLabel = game.players.X === 'AI' || game.players.O === 'AI' ? `vs AI (${cap(game.difficulty)})` : cap(game.mode);
  const lines = [
    `- ${EMOJIS.crown} **Tic Tac Toe** • ${game.size}x${game.size} • ${modeLabel}${spectating ? ' • Spectating' : ''}`,
    `> ${X_MARK} ${nameOf(game, game.players.X)}`,
    `> ${O_MARK} ${nameOf(game, game.players.O)}`,
  ];
  if (!over) {
    const tid = game.players[game.turn];
    lines.push(`> **Turn:** ${markEmoji(game.turn)} ${nameOf(game, tid)}` +
      (game.deadline ? ` • ${EMOJIS.clock} <t:${Math.floor(game.deadline / 1000)}:R>` : ''));
    if (game.drawOffer) lines.push(`> ${EMOJIS.warn} **Draw offered** by <@${game.drawOffer}>`);
  }
  if (game.lastMove !== null) {
    const lm = game.moves[game.moves.length - 1];
    lines.push(`> **Last move:** ${markEmoji(lm.m)} at ${cellName(game.lastMove, game.size)}`);
  }
  let accent = game.turn === 'X' ? 0x3D6BFF : 0xED4245;
  if (over) {
    const { winner, reason } = game.result;
    const why = { resign: ' (resigned)', timeout: ' (ran out of time)', 'draw agreed': ' (draw agreed)', expired: ' (game expired)' }[reason] || '';
    if (winner) { lines.push(`> ${EMOJIS.tick} **Winner:** ${markEmoji(winner)} ${nameOf(game, game.players[winner])}${why}`); accent = 0x57F287; }
    else { lines.push(`> **Draw!**${why}`); accent = 0xFEE75C; }
    for (const s of game.summary) lines.push(`> ${s}`);
    if (game.rematch.size > 0 && !opts.disabled) lines.push(`> **Rematch votes:** ${game.rematch.size}/2`);
  }

  const container = new ContainerBuilder().setAccentColor(accent)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')))
    .addSeparatorComponents(new SeparatorBuilder());

  if (game.size === 5) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(boardTextGrid(game)));
    if (!spectating) container.addActionRowComponents(cellSelectRow(game, over || !!opts.disabled));
  } else {
    for (const row of boardRows(game, over || !!opts.disabled)) container.addActionRowComponents(row);
  }

  if (spectating) return container;

  const control = new ActionRowBuilder();
  const vsAi = game.players.X === 'AI' || game.players.O === 'AI';
  if (over) {
    control.addComponents(new ButtonBuilder().setCustomId('ttt_rematch').setLabel('Rematch').setStyle(ButtonStyle.Success).setDisabled(!!opts.disabled));
  } else if (game.drawOffer) {
    control.addComponents(
      new ButtonBuilder().setCustomId('ttt_draw_accept').setLabel('Accept Draw').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('ttt_draw_decline').setLabel('Decline').setStyle(ButtonStyle.Danger),
    );
  } else {
    control.addComponents(new ButtonBuilder().setCustomId('ttt_resign').setLabel('Resign').setStyle(ButtonStyle.Danger));
    if (!vsAi) control.addComponents(new ButtonBuilder().setCustomId('ttt_draw').setLabel('Offer Draw').setStyle(ButtonStyle.Secondary));
  }
  container.addActionRowComponents(control);
  return container;
}

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
const sendPanel = (message, text, color) =>
  message.reply({ components: [panel(text, color)], flags: V2, allowedMentions: { parse: [] } });

function usageText() {
  const p = config.prefix;
  return `- ${EMOJIS.crown} **Tic Tac Toe Command Usage**\n\n` +
    `**Play**\n` +
    `> \`${p}ttt @user [ranked] [4x4|5x5]\` - Challenge a player\n` +
    `> \`${p}ttt ai [easy|medium|hard] [4x4|5x5] [o]\` - Play the AI (\`o\` = AI moves first)\n\n` +
    `**Stats**\n` +
    `> \`${p}ttt profile [@user]\` - Rating, rank and record\n` +
    `> \`${p}ttt achievements [@user]\` - Full badge list\n` +
    `> \`${p}ttt h2h @user\` - Your head-to-head record vs them\n` +
    `> \`${p}ttt lb [rating|wins|streak]\` - Leaderboard\n` +
    `> \`${p}ttt history [@user]\` - Recent games\n` +
    `> \`${p}ttt replay [@user]\` - Step through the last game\n` +
    `> \`${p}ttt spectate @user\` - Watch their live game\n\n` +
    `**Rules**\n` +
    `> 3x3 needs 3 in a row; 4x4 and 5x5 need 4. You have 45 seconds per move.`;
}

// ============================================================
// GAME SESSION (collector-based; one per message)
// ============================================================
const activeUsers = new Set();
const liveGames = new Map(); // userId -> game (only while status === 'playing')
function lockPlayers(g) { for (const id of Object.values(g.players)) if (id !== 'AI') { activeUsers.add(id); liveGames.set(id, g); } }
function unlockPlayers(g) { for (const id of Object.values(g.players)) if (id !== 'AI') { activeUsers.delete(id); liveGames.delete(id); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));

function runGame(sent, initial) {
  let game = initial;
  lockPlayers(game);
  const collector = sent.createMessageComponentCollector({ time: GAME_MS });
  const edit = (opts = {}) => sent.edit({ components: [render(game, opts)], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});

  function settle() {
    unlockPlayers(game);
    collector.resetTimer({ time: REMATCH_MS });
  }

  function armTimer() {
    clearTimeout(game.timer);
    if (game.status !== 'playing') return;
    if (game.players[game.turn] === 'AI') { game.deadline = null; return; }
    game.deadline = Date.now() + TURN_MS;
    game.timer = setTimeout(async () => {
      if (game.status !== 'playing') return;
      finish(game, game.turn === 'X' ? 'O' : 'X', 'timeout');
      settle();
      await edit();
    }, TURN_MS);
  }

  async function aiTurn() {
    if (game.status !== 'playing' || game.players[game.turn] !== 'AI') return;
    await sleep(700);
    if (game.status !== 'playing') return;
    const idx = aiMove(game.board.slice(), game.lines, game.turn, game.difficulty, game.size);
    const res = applyMove(game, idx);
    if (res.end) { finish(game, res.winner, 'win'); settle(); } else armTimer();
    await edit();
  }

  armTimer();
  aiTurn();

  collector.on('collect', async i => {
    const id = i.customId;
    const players = Object.values(game.players);
    if (!players.includes(i.user.id)) {
      await i.reply({ content: err(`You're not part of this game. Start your own with \`${config.prefix}ttt\`.`), flags: EPHEMERAL });
      return;
    }
    const upd = () => i.update({ components: [render(game)], flags: V2, allowedMentions: { parse: [] } });

    const isCellPick = id.startsWith('ttt_cell_') || id === 'ttt_move_select';
    if (isCellPick) {
      if (game.status !== 'playing') { await i.reply({ content: err('This game is already over.'), flags: EPHEMERAL }); return; }
      if (game.drawOffer) { await i.reply({ content: err('A draw offer is pending. Respond to it first.'), flags: EPHEMERAL }); return; }
      if (game.players[game.turn] !== i.user.id) { await i.reply({ content: err("It's not your turn."), flags: EPHEMERAL }); return; }
      const idx = id === 'ttt_move_select' ? parseInt(i.values[0], 10) : parseInt(id.slice(9), 10);
      if (game.board[idx]) { await i.reply({ content: err('That square is already taken.'), flags: EPHEMERAL }); return; }
      const res = applyMove(game, idx);
      if (res.end) { finish(game, res.winner, 'win'); settle(); } else armTimer();
      await upd();
      if (!res.end) aiTurn();
      return;
    }

    if (id === 'ttt_resign') {
      if (game.status !== 'playing') return;
      const mark = game.players.X === i.user.id ? 'X' : 'O';
      finish(game, mark === 'X' ? 'O' : 'X', 'resign');
      settle();
      await upd();
      return;
    }

    if (id === 'ttt_draw') {
      if (game.status !== 'playing' || game.drawOffer) { await i.reply({ content: err('You cannot offer a draw right now.'), flags: EPHEMERAL }); return; }
      game.drawOffer = i.user.id;
      await upd();
      return;
    }

    if (id === 'ttt_draw_accept' || id === 'ttt_draw_decline') {
      if (!game.drawOffer || game.status !== 'playing') return;
      if (game.drawOffer === i.user.id) { await i.reply({ content: err("You can't answer your own draw offer."), flags: EPHEMERAL }); return; }
      if (id === 'ttt_draw_accept') { finish(game, null, 'draw agreed'); settle(); }
      else game.drawOffer = null;
      await upd();
      return;
    }

    if (id === 'ttt_rematch') {
      if (game.status !== 'over') return;
      const vsAi = players.includes('AI');
      game.rematch.add(i.user.id);
      if (!vsAi && game.rematch.size < 2) { await upd(); return; }
      const busy = players.filter(p => p !== 'AI' && activeUsers.has(p));
      if (busy.length) { await i.reply({ content: err('A player is already in another game.'), flags: EPHEMERAL }); return; }
      game = createGame({ size: game.size, players: { X: game.players.O, O: game.players.X }, mode: game.mode, difficulty: game.difficulty });
      lockPlayers(game);
      collector.resetTimer({ time: GAME_MS });
      armTimer();
      await upd();
      aiTurn();
    }
  });

  collector.on('end', async () => {
    clearTimeout(game.timer);
    if (game.status === 'playing') { game.status = 'over'; game.result = { winner: null, reason: 'expired' }; }
    unlockPlayers(game);
    await edit({ disabled: true });
  });
}

// ============================================================
// COMMAND HELPERS
// ============================================================
async function resolveUser(message, token) {
  const mention = message.mentions.users.first();
  if (mention) return mention;
  if (token && /^\d{15,20}$/.test(token)) return message.client.users.fetch(token).catch(() => null);
  return null;
}

function parseOptions(args) {
  const opts = { size: 3, mode: 'casual', difficulty: 'medium', humanSecond: false };
  for (const raw of args) {
    const t = raw.toLowerCase();
    if (/^([345])(x[345])?$/.test(t)) opts.size = parseInt(t[0], 10);
    else if (['easy', 'medium', 'hard'].includes(t)) opts.difficulty = t;
    else if (t === 'ranked') opts.mode = 'ranked';
    else if (t === 'casual') opts.mode = 'casual';
    else if (t === 'o') opts.humanSecond = true;
  }
  return opts;
}

async function startAi(message, userId, opts, existingMessage) {
  const players = opts.humanSecond ? { X: 'AI', O: userId } : { X: userId, O: 'AI' };
  const game = createGame({ size: opts.size, players, mode: 'casual', difficulty: opts.difficulty });
  const payload = { components: [render(game)], flags: V2, allowedMentions: { parse: [] } };
  const sent = existingMessage ? await existingMessage.edit(payload) : await message.reply(payload);
  runGame(sent, game);
}

async function startChallenge(message, opponent, opts) {
  const host = message.author;
  const text = `- ${EMOJIS.crown} **Tic Tac Toe Challenge**\n` +
    `> <@${host.id}> challenged <@${opponent.id}>\n` +
    `> **Mode:** ${cap(opts.mode)} • **Board:** ${opts.size}x${opts.size}\n` +
    `> ${EMOJIS.clock} Expires <t:${Math.floor((Date.now() + CHALLENGE_MS) / 1000)}:R>`;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ttt_accept').setLabel('Accept').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('ttt_decline').setLabel('Decline').setStyle(ButtonStyle.Danger),
  );
  const container = panel(text, 0x3D6BFF).addActionRowComponents(row);
  activeUsers.add(host.id);
  const sent = await message.reply({ components: [container], flags: V2, allowedMentions: { users: [opponent.id] } });

  const collector = sent.createMessageComponentCollector({ time: CHALLENGE_MS });
  collector.on('collect', async i => {
    const isHost = i.user.id === host.id;
    if (i.customId === 'ttt_decline' && (isHost || i.user.id === opponent.id)) {
      collector.stop('declined');
      await i.update({ components: [panel(`${EMOJIS.cross} | Challenge ${isHost ? 'cancelled' : 'declined'}.`, 0xED4245)], flags: V2 });
      return;
    }
    if (i.user.id !== opponent.id) { await i.reply({ content: err('Only the challenged player can accept this.'), flags: EPHEMERAL }); return; }
    if (activeUsers.has(opponent.id)) { await i.reply({ content: err("You're already in another game."), flags: EPHEMERAL }); return; }
    collector.stop('accepted');
    activeUsers.delete(host.id);
    const players = Math.random() < 0.5 ? { X: host.id, O: opponent.id } : { X: opponent.id, O: host.id };
    const game = createGame({ size: opts.size, players, mode: opts.mode });
    await i.update({ components: [render(game)], flags: V2, allowedMentions: { parse: [] } });
    runGame(sent, game);
  });
  collector.on('end', async (_, reason) => {
    if (reason === 'accepted' || reason === 'declined') return;
    activeUsers.delete(host.id);
    await sent.edit({ components: [panel(`${EMOJIS.clock} | Challenge expired.`, 0xFEE75C)], flags: V2 }).catch(() => {});
  });
}

async function showProfile(message, user) {
  const p = DATA.players[user.id];
  if (!p || p.games === 0) { await message.reply(err(`${user.id === message.author.id ? "You haven't" : `${user.username} hasn't`} played any games yet.`)); return; }
  const level = levelFromXp(p.xp), next = 50 * level * level;
  const rate = p.games ? Math.round((p.wins / p.games) * 100) : 0;
  const rank = getRank(p.rating);
  const text = `- ${EMOJIS.crown} **${user.username} — Tic Tac Toe Profile**\n` +
    `> **Rating:** ${p.rating} • **Rank:** ${rank.name}\n` +
    `> ${progressBar(p.rating)}\n` +
    `> **Level:** ${level} • ${p.xp}/${next} XP\n` +
    `> **Record:** ${p.wins}W ${p.losses}L ${p.draws}D • ${rate}% win rate\n` +
    `> **Streak:** ${p.streak} (best ${p.bestStreak})\n` +
    `> **vs AI:** ${p.vsAi.wins}W ${p.vsAi.losses}L ${p.vsAi.draws}D • **Ranked:** ${p.ranked.wins}W ${p.ranked.losses}L ${p.ranked.draws}D\n` +
    `> **Achievements:** ${p.achievements.length}/${ACHIEVEMENTS.length} — use \`${config.prefix}ttt achievements\` for the full list`;
  await sendPanel(message, text, 0x3D6BFF);
}

async function showAchievements(message, user) {
  const p = DATA.players[user.id];
  const unlocked = p ? p.achievements : [];
  const lines = ACHIEVEMENTS.map(a => `> ${unlocked.includes(a.id) ? EMOJIS.tick : EMOJIS.cross} **${a.name}**`).join('\n');
  await sendPanel(message, `- ${EMOJIS.crown} **${user.username} — Achievements (${unlocked.length}/${ACHIEVEMENTS.length})**\n${lines}`, 0x3D6BFF);
}

async function showHeadToHead(message, me, opponent) {
  const p = DATA.players[me.id];
  const rec = p && p.h2h[opponent.id];
  if (!rec) { await message.reply(err(`You haven't played ${opponent.username} yet.`)); return; }
  const total = rec.wins + rec.losses + rec.draws;
  const text = `- ${EMOJIS.crown} **${me.username} vs ${opponent.username}**\n` +
    `> **Record:** ${rec.wins}W ${rec.losses}L ${rec.draws}D (${total} games)\n` +
    `> **Win rate:** ${total ? Math.round((rec.wins / total) * 100) : 0}%`;
  await sendPanel(message, text, 0x3D6BFF);
}

async function showLeaderboard(message, kind) {
  const entries = Object.entries(DATA.players).filter(([, p]) => p.games > 0);
  const keyFn = { rating: p => p.rating, wins: p => p.wins, streak: p => p.bestStreak }[kind] || (p => p.rating);
  const label = { rating: 'Rating', wins: 'Wins', streak: 'Best Streak' }[kind] || 'Rating';
  const top = entries.sort((a, b) => keyFn(b[1]) - keyFn(a[1])).slice(0, 10);
  if (!top.length) { await message.reply(err('No games have been recorded yet.')); return; }
  const medals = ['🥇', '🥈', '🥉'];
  const lines = top.map(([id, p], n) =>
    `> ${medals[n] || `**${n + 1}.**`} <@${id}> — ${keyFn(p)}${label === 'Rating' ? ` (${getRank(p.rating).name})` : ''}`).join('\n');
  await sendPanel(message, `- ${EMOJIS.crown} **Tic Tac Toe Leaderboard — ${label}**\n${lines}`, 0xFEE75C);
}

async function showHistory(message, user) {
  const p = DATA.players[user.id];
  if (!p || !p.recent.length) { await message.reply(err('No recent games found.')); return; }
  const icon = { win: EMOJIS.tick, loss: EMOJIS.cross, draw: '➖' };
  const lines = p.recent.slice(0, 10).map(g =>
    `> ${icon[g.out]} **${cap(g.out)}** vs ${g.opp === 'AI' ? 'AI' : `<@${g.opp}>`} • ${g.size}x${g.size} • ${cap(g.mode)} • <t:${Math.floor(g.at / 1000)}:R>`).join('\n');
  await sendPanel(message, `- ${EMOJIS.crown} **${user.username} — Recent Games**\n${lines}`, 0x3D6BFF);
}

async function showReplay(message, user) {
  const rep = DATA.replays[user.id];
  if (!rep) { await message.reply(err('No replay found. Finish a game first.')); return; }
  let step = rep.moves.length;
  const build = disabled => {
    const board = Array(rep.size * rep.size).fill(null);
    rep.moves.slice(0, step).forEach(m => { board[m.i] = m.m; });
    const grid = [];
    for (let r = 0; r < rep.size; r++) {
      grid.push(board.slice(r * rep.size, (r + 1) * rep.size).map(v => (v ? markEmoji(v) : EMPTY_MARK)).join(''));
    }
    const last = step > 0 ? rep.moves[step - 1] : null;
    const text = `- ${EMOJIS.crown} **Replay — ${user.username}**\n${grid.join('\n')}\n` +
      `> **Move ${step}/${rep.moves.length}**${last ? ` • ${markEmoji(last.m)} at ${cellName(last.i, rep.size)}` : ''}\n` +
      `> **Result:** ${rep.winner ? `${markEmoji(rep.winner)} won` : 'Draw'} (${rep.reason})`;
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('rp_first').setLabel('⏮').setStyle(ButtonStyle.Secondary).setDisabled(disabled || step === 0),
      new ButtonBuilder().setCustomId('rp_prev').setLabel('◀').setStyle(ButtonStyle.Primary).setDisabled(disabled || step === 0),
      new ButtonBuilder().setCustomId('rp_next').setLabel('▶').setStyle(ButtonStyle.Primary).setDisabled(disabled || step === rep.moves.length),
      new ButtonBuilder().setCustomId('rp_last').setLabel('⏭').setStyle(ButtonStyle.Secondary).setDisabled(disabled || step === rep.moves.length),
    );
    return panel(text, 0x3D6BFF).addActionRowComponents(row);
  };
  const sent = await message.reply({ components: [build(false)], flags: V2 });
  const collector = sent.createMessageComponentCollector({ time: 120000 });
  collector.on('collect', async i => {
    if (i.user.id !== message.author.id) { await i.reply({ content: err('Only the person who opened this replay can use it.'), flags: EPHEMERAL }); return; }
    if (i.customId === 'rp_first') step = 0;
    else if (i.customId === 'rp_prev') step = Math.max(0, step - 1);
    else if (i.customId === 'rp_next') step = Math.min(rep.moves.length, step + 1);
    else step = rep.moves.length;
    await i.update({ components: [build(false)], flags: V2 });
  });
  collector.on('end', () => sent.edit({ components: [build(true)], flags: V2 }).catch(() => {}));
}

async function showSpectate(message, user) {
  const game = liveGames.get(user.id);
  if (!game) { await message.reply(err(`${user.username} isn't in a live game right now.`)); return; }
  const build = () => render(liveGames.get(user.id) || game, { spectator: true });
  const sent = await message.reply({ components: [build()], flags: V2, allowedMentions: { parse: [] } });
  const interval = setInterval(async () => {
    const live = liveGames.get(user.id);
    if (!live || live.status !== 'playing') {
      clearInterval(interval);
      await sent.edit({ components: [build()], flags: V2 }).catch(() => {});
      return;
    }
    await sent.edit({ components: [render(live, { spectator: true })], flags: V2 }).catch(() => clearInterval(interval));
  }, 4000);
  setTimeout(() => clearInterval(interval), 10 * 60000);
}

async function showMenu(message) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('menu_easy').setLabel('AI: Easy').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('menu_medium').setLabel('AI: Medium').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('menu_hard').setLabel('AI: Hard').setStyle(ButtonStyle.Danger),
  );
  const sent = await message.reply({ components: [panel(usageText()).addActionRowComponents(row)], flags: V2 });
  const collector = sent.createMessageComponentCollector({ time: 60000 });
  collector.on('collect', async i => {
    if (i.user.id !== message.author.id) { await i.reply({ content: err('Only the person who opened this menu can use it.'), flags: EPHEMERAL }); return; }
    if (activeUsers.has(i.user.id)) { await i.reply({ content: err("You're already in a game."), flags: EPHEMERAL }); return; }
    collector.stop('started');
    await i.deferUpdate();
    await startAi(message, i.user.id, { size: 3, difficulty: i.customId.replace('menu_', ''), humanSecond: false }, sent);
  });
  collector.on('end', (_, reason) => {
    if (reason !== 'started') sent.edit({ components: [panel(usageText())], flags: V2 }).catch(() => {});
  });
}

module.exports = {
  name: 'tictactoe',
  aliases: ['ttt'],
  async execute(message, args) {
    const sub = (args[0] || '').toLowerCase();
    if (!sub) return showMenu(message);
    if (['help', 'usage'].includes(sub)) return sendPanel(message, usageText());

    if (['profile', 'stats', 'p'].includes(sub)) {
      const user = (await resolveUser(message, args[1])) || message.author;
      return showProfile(message, user);
    }
    if (sub === 'achievements') {
      const user = (await resolveUser(message, args[1])) || message.author;
      return showAchievements(message, user);
    }
    if (sub === 'h2h' || sub === 'headtohead') {
      const opponent = await resolveUser(message, args[1]);
      if (!opponent) { await message.reply(err('Mention a player to compare records with.')); return; }
      return showHeadToHead(message, message.author, opponent);
    }
    if (['lb', 'leaderboard', 'top'].includes(sub)) return showLeaderboard(message, (args[1] || 'rating').toLowerCase());
    if (['history', 'hist'].includes(sub)) return showHistory(message, (await resolveUser(message, args[1])) || message.author);
    if (sub === 'replay') return showReplay(message, (await resolveUser(message, args[1])) || message.author);
    if (sub === 'spectate' || sub === 'watch') {
      const target = await resolveUser(message, args[1]);
      if (!target) { await message.reply(err('Mention the player whose game you want to watch.')); return; }
      return showSpectate(message, target);
    }

    if (activeUsers.has(message.author.id)) {
      await message.reply(err('You already have a game running. Finish it first.'));
      return;
    }

    if (['ai', 'bot', 'computer'].includes(sub)) {
      return startAi(message, message.author.id, parseOptions(args.slice(1)));
    }

    const opponent = await resolveUser(message, args[0]);
    if (!opponent) {
      await message.reply(err('Please provide a valid player mention or a valid option.'));
      await sendPanel(message, usageText());
      return;
    }
    if (opponent.bot) { await message.reply(err('You cannot challenge a bot. Use `' + config.prefix + 'ttt ai` to play the AI.')); return; }
    if (opponent.id === message.author.id) { await message.reply(err('You cannot challenge yourself.')); return; }
    if (activeUsers.has(opponent.id)) { await message.reply(err(`${opponent.username} is already in a game.`)); return; }
    return startChallenge(message, opponent, parseOptions(args.slice(1)));
  },
};
