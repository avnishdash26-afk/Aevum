'use strict';
// The cartoon look, applied to raw RGB pixels: smooth shading, a small palette, black outlines on edges, and more vivid colours.
// Pure JavaScript, so it does not depend on any image library.

const LEVELS = 6;      // colours per channel after reduction
const EDGE_THRESHOLD = 55;
const SATURATION = 1.3;

// Averages each pixel with its neighbours, several times, to remove fine texture.
function smooth(src, w, h, radius = 2, passes = 3) {
  let cur = Float32Array.from(src);
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(cur.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -radius; dx <= radius; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const i = (yy * w + xx) * 3;
            r += cur[i]; g += cur[i + 1]; b += cur[i + 2]; n++;
          }
        }
        const o = (y * w + x) * 3;
        out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
      }
    }
    cur = out;
  }
  return cur;
}

// Reduces each channel to a few steps, which gives flat colour areas.
function posterize(v) {
  const step = 255 / (LEVELS - 1);
  return Math.min(255, Math.round(v / step) * step);
}

// Brightness of each pixel, used to find edges.
function luminance(buf, w, h) {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    out[i] = 0.299 * buf[i * 3] + 0.587 * buf[i * 3 + 1] + 0.114 * buf[i * 3 + 2];
  }
  return out;
}

// Marks pixels on an edge, using the Sobel operator on brightness.
function edges(lum, w, h) {
  const mask = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -lum[i - w - 1] - 2 * lum[i - 1] - lum[i + w - 1] + lum[i - w + 1] + 2 * lum[i + 1] + lum[i + w + 1];
      const gy = -lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1] + lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1];
      if (Math.hypot(gx, gy) > EDGE_THRESHOLD * 4) mask[i] = 1;
    }
  }
  // Thicken the lines slightly, so they read as ink
  const thick = new Uint8Array(mask);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (mask[i]) thick[i + 1] = thick[i - 1] = thick[i + w] = thick[i - w] = 1;
    }
  }
  return thick;
}

// Pushes each colour away from its grey value, so the colours look more vivid.
function saturate(r, g, b) {
  const grey = 0.299 * r + 0.587 * g + 0.114 * b;
  const f = s => Math.max(0, Math.min(255, grey + (s - grey) * SATURATION));
  return [f(r), f(g), f(b)];
}

// src: raw RGB bytes. Returns raw RGB bytes of the same size.
function cartoonize(src, w, h) {
  const smoothed = smooth(src, w, h);
  const lum = luminance(smoothed, w, h);
  const lines = edges(lum, w, h);
  const out = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const o = i * 3;
    if (lines[i]) {
      out[o] = out[o + 1] = out[o + 2] = 16;
      continue;
    }
    const [r, g, b] = saturate(smoothed[o], smoothed[o + 1], smoothed[o + 2]);
    out[o] = posterize(r);
    out[o + 1] = posterize(g);
    out[o + 2] = posterize(b);
  }
  return out;
}

module.exports = { cartoonize };
