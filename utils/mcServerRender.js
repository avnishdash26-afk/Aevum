'use strict';
const { createCanvas, loadImage } = require('canvas');

const W = 760;
const H = 230;
const TITLE_MAX = 460;
const MOTD_X = 140;
const MOTD_MAX_X = 620;

// Draws one MOTD line: each segment in its own colour, with a shadow like the game
function drawMotdLine(ctx, segments, x, y, size) {
  let cx = x;
  for (const seg of segments) {
    const weight = seg.bold ? 'bold ' : '';
    const slant = seg.italic ? 'italic ' : '';
    ctx.font = `${slant}${weight}${size}px sans-serif`;
    let text = seg.text;
    while (text && cx + ctx.measureText(text).width > MOTD_MAX_X) {
      text = text.slice(0, -1);
    }
    if (!text) break;
    const width = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(text, cx + 2, y + 2);
    ctx.fillStyle = seg.color;
    ctx.fillText(text, cx, y);
    if (seg.underline) ctx.fillRect(cx, y + 4, width, 2);
    if (seg.strike) ctx.fillRect(cx, y - size / 3, width, 2);
    cx += width;
  }
}

// Renders the server card: icon, address, MOTD with its real colours, status, latency and players
async function renderServerBanner({ title, online, favicon, motdLines, latency, players }) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Dark background with a faint texture
  ctx.fillStyle = '#1c1c22';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < H; y += 16) {
    for (let x = (y / 16) % 2 ? 16 : 0; x < W; x += 32) ctx.fillRect(x, y, 16, 16);
  }
  ctx.strokeStyle = '#3a3a48';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, W - 4, H - 4);

  // Server icon (grey placeholder when offline or no icon)
  ctx.fillStyle = '#3c3c46';
  ctx.fillRect(24, 24, 96, 96);
  if (online && favicon) {
    const icon = await loadImage(favicon);
    ctx.drawImage(icon, 24, 24, 96, 96);
  } else {
    ctx.fillStyle = '#8a8a96';
    ctx.font = 'bold 56px sans-serif';
    ctx.fillText('?', 60, 94);
  }

  // Server address as the title, shrunk to fit
  let size = 32;
  ctx.font = `bold ${size}px sans-serif`;
  while (ctx.measureText(title).width > TITLE_MAX && size > 18) {
    size -= 2;
    ctx.font = `bold ${size}px sans-serif`;
  }
  ctx.fillStyle = '#000000';
  ctx.fillText(title, MOTD_X + 2, 62);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(title, MOTD_X, 60);

  if (online) {
    // MOTD lines, real colours and formatting
    const lines = motdLines.slice(0, 2);
    lines.forEach((segments, i) => drawMotdLine(ctx, segments, MOTD_X, 100 + i * 32, 24));

    // Latency bars on the right, coloured by speed
    const colour = latency < 100 ? '#55FF55' : latency < 200 ? '#FFFF55' : latency < 400 ? '#FFAA00' : '#FF5555';
    const filled = latency < 100 ? 5 : latency < 200 ? 4 : latency < 400 ? 3 : latency < 800 ? 2 : 1;
    for (let b = 0; b < 5; b++) {
      ctx.fillStyle = b < filled ? colour : '#3a3a48';
      ctx.fillRect(660 + b * 14, 168 - (b + 1) * 8, 10, (b + 1) * 8);
    }
    ctx.fillStyle = '#e6e9f0';
    ctx.font = '18px sans-serif';
    ctx.fillText(`${latency} ms`, 660, 194);

    // Player count
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '20px sans-serif';
    ctx.fillText(`Players: ${players.online} / ${players.max}`, MOTD_X, 200);
  } else {
    ctx.fillStyle = '#FF5555';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText("Can't connect to server.", MOTD_X, 110);
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '18px sans-serif';
    ctx.fillText('The server may be offline, restarting, or the address is wrong.', MOTD_X, 146);
  }

  return canvas.toBuffer('image/png');
}

module.exports = { renderServerBanner };
