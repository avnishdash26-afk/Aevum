'use strict';
const { createCanvas, loadImage } = require('canvas');

const S = 6;            // pixel scale for the body figure
const CARD_W = 780;
const CARD_H = 320;
const GOLD = '#ffb347';

// Copies one rectangle of the skin texture, optionally mirrored
function drawPart(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh, flip = false) {
  ctx.save();
  if (flip) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

// Front view of the player: head, body, arms and legs, with the outer layers on top
function drawFigure(ctx, skin, slim, x0, y0) {
  const armW = slim ? 3 : 4;
  const legacy = skin.height === 32;   // old 64x32 skins have no separate left arm or leg
  const bodyX = x0 + armW * S;
  const bodyY = y0 + 8 * S;
  const legY = bodyY + 12 * S;

  // Arms and legs: viewer-left is the player's right side
  drawPart(ctx, skin, 44, 20, armW, 12, x0, bodyY, armW * S, 12 * S);
  if (legacy) drawPart(ctx, skin, 44, 20, armW, 12, bodyX + 8 * S, bodyY, armW * S, 12 * S, true);
  else drawPart(ctx, skin, 36, 52, armW, 12, bodyX + 8 * S, bodyY, armW * S, 12 * S);

  drawPart(ctx, skin, 4, 20, 4, 12, bodyX, legY, 4 * S, 12 * S);
  if (legacy) drawPart(ctx, skin, 4, 20, 4, 12, bodyX + 4 * S, legY, 4 * S, 12 * S, true);
  else drawPart(ctx, skin, 20, 52, 4, 12, bodyX + 4 * S, legY, 4 * S, 12 * S);

  // Body and head
  drawPart(ctx, skin, 20, 20, 8, 12, bodyX, bodyY, 8 * S, 12 * S);
  drawPart(ctx, skin, 8, 8, 8, 8, bodyX, y0, 8 * S, 8 * S);

  if (!legacy) {
    // Outer layers (jacket, sleeves, trousers)
    drawPart(ctx, skin, 20, 36, 8, 12, bodyX, bodyY, 8 * S, 12 * S);
    drawPart(ctx, skin, 44, 36, armW, 12, x0, bodyY, armW * S, 12 * S);
    drawPart(ctx, skin, 52, 52, armW, 12, bodyX + 8 * S, bodyY, armW * S, 12 * S);
    drawPart(ctx, skin, 4, 36, 4, 12, bodyX, legY, 4 * S, 12 * S);
    drawPart(ctx, skin, 4, 52, 4, 12, bodyX + 4 * S, legY, 4 * S, 12 * S);
  }
  // Hat layer on top of the head
  drawPart(ctx, skin, 40, 8, 8, 8, bodyX, y0, 8 * S, 8 * S);
}

// Renders the player card: skin, name, title and cape only. Details live in the embed text.
async function renderPlayerCard({ name, title, skinBuffer, capeBuffer, slim }) {
  const canvas = createCanvas(CARD_W, CARD_H);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // Background
  const bg = ctx.createLinearGradient(0, 0, 0, CARD_H);
  bg.addColorStop(0, '#1b1f2a');
  bg.addColorStop(1, '#0d0f16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Soft glow behind the figure
  const glow = ctx.createRadialGradient(108, 170, 10, 108, 170, 190);
  glow.addColorStop(0, 'rgba(255,179,71,0.22)');
  glow.addColorStop(1, 'rgba(255,179,71,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // Border and accent bar
  ctx.strokeStyle = '#2b3345';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, CARD_W - 4, CARD_H - 4);
  ctx.fillStyle = GOLD;
  ctx.fillRect(18, 22, 4, CARD_H - 44);

  // Full-body skin on the left
  if (skinBuffer) {
    const skin = await loadImage(skinBuffer);
    drawFigure(ctx, skin, slim, 60, 50);
  } else {
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '20px sans-serif';
    ctx.fillText('No skin set', 80, 150);
  }

  // Header
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('MINECRAFT PLAYER', 300, 70);

  // Name, shrunk if needed so it never reaches the cape panel
  ctx.fillStyle = '#ffffff';
  let size = 56;
  ctx.font = `bold ${size}px sans-serif`;
  while (ctx.measureText(name).width > 330 && size > 24) {
    size -= 2;
    ctx.font = `bold ${size}px sans-serif`;
  }
  ctx.fillText(name, 300, 150);

  // Title chip, only when the player has a title
  if (title) {
    ctx.font = 'bold 22px sans-serif';
    const chipW = ctx.measureText(title).width + 36;
    ctx.fillStyle = 'rgba(255,179,71,0.18)';
    ctx.fillRect(300, 172, chipW, 40);
    ctx.fillStyle = GOLD;
    ctx.fillText(title, 318, 200);
  }

  // Cape panel on the right
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(650, 108, 100, 140);
  ctx.strokeStyle = '#2b3345';
  ctx.lineWidth = 2;
  ctx.strokeRect(650, 108, 100, 140);

  ctx.fillStyle = GOLD;
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('CAPE', 660, 96);

  if (capeBuffer) {
    const cape = await loadImage(capeBuffer);
    drawPart(ctx, cape, 1, 1, 10, 16, 660, 118, 80, 120);
  } else {
    ctx.fillStyle = '#9aa4b8';
    ctx.font = '16px sans-serif';
    ctx.fillText('No cape', 668, 182);
  }

  // Footer
  ctx.fillStyle = '#6b7385';
  ctx.font = '14px sans-serif';
  ctx.fillText('Live data · Mojang', 300, 296);

  return canvas.toBuffer('image/png');
}

module.exports = { renderPlayerCard };
