'use strict';
// Graphs of a function of x, drawn as SVG and turned into a PNG for Discord.
const { C } = require('./engine');
const { compileNumeric } = require('./evaluator');

const W = 900, H = 600, PAD = 60;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Sample the function over [lo, hi]. Values that are not real, or that cannot be worked out, are gaps.
function sample(expr, lo, hi, n = 900) {
  const f = compileNumeric(expr);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const x = lo + ((hi - lo) * i) / n;
    let y = NaN;
    try {
      const z = f({ x: new C(x, 0) });
      y = Math.abs(z.im) < 1e-9 ? z.re : NaN;
    } catch (error) {
      y = NaN;
    }
    pts.push([x, Number.isFinite(y) ? y : NaN]);
  }
  return pts;
}

// A round step for the axis labels, such as 1, 2, 5, 10, 20.
function niceStep(span) {
  const raw = span / 8;
  const p = 10 ** Math.floor(Math.log10(raw));
  const r = raw / p;
  return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * p;
}

// The SVG drawing of y = expr over [lo, hi].
function svgFor(expr, lo, hi) {
  if (!(lo < hi)) throw new Error('the range must go from a smaller number to a larger one');
  const pts = sample(expr, lo, hi);
  const ys = pts.map(p => p[1]).filter(Number.isFinite);
  if (!ys.length) throw new Error('the function has no real values in this range');
  let ymin = Math.min(...ys), ymax = Math.max(...ys);
  if (ymax - ymin < 1e-9) { ymin -= 1; ymax += 1; }
  const pad = (ymax - ymin) * 0.08;
  ymin -= pad; ymax += pad;
  const sx = x => PAD + ((x - lo) / (hi - lo)) * (W - 2 * PAD);
  const sy = y => H - PAD - ((y - ymin) / (ymax - ymin)) * (H - 2 * PAD);
  // Break the line where the function is not defined, or jumps across the picture (an asymptote).
  const jump = (ymax - ymin) * 0.6;
  let d = '', prev = null;
  for (const [x, y] of pts) {
    if (!Number.isFinite(y) || (prev !== null && Math.abs(y - prev) > jump)) { prev = null; continue; }
    d += `${prev === null ? 'M' : 'L'}${sx(x).toFixed(1)},${sy(y).toFixed(1)} `;
    prev = y;
  }
  const sxStep = niceStep(hi - lo), syStep = niceStep(ymax - ymin);
  const grid = [];
  for (let x = Math.ceil(lo / sxStep) * sxStep; x <= hi; x += sxStep) {
    grid.push(`<line x1="${sx(x)}" y1="${PAD}" x2="${sx(x)}" y2="${H - PAD}" stroke="#e5e7eb"/>`);
    grid.push(`<text x="${sx(x)}" y="${H - PAD + 20}" font-size="14" text-anchor="middle" fill="#374151">${+x.toFixed(6)}</text>`);
  }
  for (let y = Math.ceil(ymin / syStep) * syStep; y <= ymax; y += syStep) {
    grid.push(`<line x1="${PAD}" y1="${sy(y)}" x2="${W - PAD}" y2="${sy(y)}" stroke="#e5e7eb"/>`);
    grid.push(`<text x="${PAD - 8}" y="${sy(y) + 5}" font-size="14" text-anchor="end" fill="#374151">${+y.toFixed(6)}</text>`);
  }
  const axes = [];
  if (ymin <= 0 && ymax >= 0) axes.push(`<line x1="${PAD}" y1="${sy(0)}" x2="${W - PAD}" y2="${sy(0)}" stroke="#111827" stroke-width="2"/>`);
  if (lo <= 0 && hi >= 0) axes.push(`<line x1="${sx(0)}" y1="${PAD}" x2="${sx(0)}" y2="${H - PAD}" stroke="#111827" stroke-width="2"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="100%" height="100%" fill="#ffffff"/>
${grid.join('\n')}
${axes.join('\n')}
<path d="${d.trim()}" fill="none" stroke="#5865F2" stroke-width="3"/>
<text x="${W / 2}" y="32" font-size="20" text-anchor="middle" fill="#111827">y = ${esc(expr)}   (x from ${+lo.toFixed(6)} to ${+hi.toFixed(6)})</text>
</svg>`;
}

// The PNG picture. Needs the sharp package, which the bot already uses.
async function renderPng(svg) {
  const sharp = require('sharp');
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// The segments where a function of x and y crosses zero, found on a grid (marching squares).
function contourSegments(F, xs, ys) {
  const segs = [];
  const interp = (x1, y1, f1, x2, y2, f2) => { const t = f1 / (f1 - f2); return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)]; };
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      const corners = [[xs[i], ys[j], F[i][j]], [xs[i + 1], ys[j], F[i + 1][j]], [xs[i + 1], ys[j + 1], F[i + 1][j + 1]], [xs[i], ys[j + 1], F[i][j + 1]]];
      if (corners.some(c => !Number.isFinite(c[2]))) continue;
      const pts = [];
      for (let k = 0; k < 4; k++) {
        const a = corners[k], b = corners[(k + 1) % 4];
        if ((a[2] < 0) !== (b[2] < 0)) pts.push(interp(a[0], a[1], a[2], b[0], b[1], b[2]));
      }
      if (pts.length === 2) segs.push([pts[0], pts[1]]);
      else if (pts.length === 4) { segs.push([pts[0], pts[1]]); segs.push([pts[2], pts[3]]); }
    }
  }
  return segs;
}

// The SVG of an equation in x and y, such as x^2 + y^2 = 4, over the square [lo, hi] × [lo, hi].
function svgForImplicit(lhs, rhs, lo, hi) {
  const F = compileNumeric(`(${lhs})-(${rhs})`);
  const N = 160;
  const xs = Array.from({ length: N + 1 }, (_, i) => lo + ((hi - lo) * i) / N);
  const grid = xs.map(x => xs.map(y => {
    try {
      const z = F({ x: new C(x, 0), y: new C(y, 0) });
      return Math.abs(z.im) < 1e-9 ? z.re : NaN;
    } catch (error) {
      return NaN;
    }
  }));
  const segs = contourSegments(grid, xs, xs);
  if (!segs.length) throw new Error('the equation has no points in this square');
  const sx = x => PAD + ((x - lo) / (hi - lo)) * (W - 2 * PAD);
  const sy = y => H - PAD - ((y - lo) / (hi - lo)) * (H - 2 * PAD);
  const d = segs.map(([p, q]) => `M${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)} L${sx(q[0]).toFixed(1)},${sy(q[1]).toFixed(1)}`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="100%" height="100%" fill="#ffffff"/>
<line x1="${PAD}" y1="${sy(0)}" x2="${W - PAD}" y2="${sy(0)}" stroke="#9ca3af"/>
<line x1="${sx(0)}" y1="${PAD}" x2="${sx(0)}" y2="${H - PAD}" stroke="#9ca3af"/>
<path d="${d}" fill="none" stroke="#5865F2" stroke-width="3"/>
<text x="${W / 2}" y="32" font-size="20" text-anchor="middle" fill="#111827">${esc(lhs)} = ${esc(rhs)}   (x and y from ${+lo.toFixed(6)} to ${+hi.toFixed(6)})</text>
</svg>`;
}

// The SVG of a curve (x(t), y(t)) for t over [tlo, thi].
function svgForParametric(xExpr, yExpr, tlo, thi) {
  if (!(tlo < thi)) throw new Error('the range of t must go from a smaller number to a larger one');
  const fx = compileNumeric(xExpr), fy = compileNumeric(yExpr);
  const N = 1200;
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const t = tlo + ((thi - tlo) * i) / N;
    try {
      const a = fx({ t: new C(t, 0) }), b = fy({ t: new C(t, 0) });
      if (Math.abs(a.im) < 1e-9 && Math.abs(b.im) < 1e-9 && Number.isFinite(a.re) && Number.isFinite(b.re)) pts.push([a.re, b.re]);
    } catch (error) {
      // skip points that cannot be worked out
    }
  }
  if (pts.length < 2) throw new Error('the curve has no real points in this range');
  const xsv = pts.map(p => p[0]), ysv = pts.map(p => p[1]);
  let x0 = Math.min(...xsv), x1 = Math.max(...xsv), y0 = Math.min(...ysv), y1 = Math.max(...ysv);
  if (x1 - x0 < 1e-9) { x0 -= 1; x1 += 1; }
  if (y1 - y0 < 1e-9) { y0 -= 1; y1 += 1; }
  const padX = (x1 - x0) * 0.08, padY = (y1 - y0) * 0.08;
  x0 -= padX; x1 += padX; y0 -= padY; y1 += padY;
  const sx = x => PAD + ((x - x0) / (x1 - x0)) * (W - 2 * PAD);
  const sy = y => H - PAD - ((y - y0) / (y1 - y0)) * (H - 2 * PAD);
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="100%" height="100%" fill="#ffffff"/>
<path d="${d}" fill="none" stroke="#5865F2" stroke-width="3"/>
<text x="${W / 2}" y="32" font-size="20" text-anchor="middle" fill="#111827">(${esc(xExpr)}, ${esc(yExpr)})   (t from ${+tlo.toFixed(6)} to ${+thi.toFixed(6)})</text>
</svg>`;
}

// A 3D wireframe of z = f(x, y) over the square [lo, hi] × [lo, hi], seen from above and to the side.
function svgForSurface(expr, lo, hi) {
  if (!(lo < hi)) throw new Error('the range must go from a smaller number to a larger one');
  const f = compileNumeric(expr);
  const N = 28;
  const axis = Array.from({ length: N + 1 }, (_, i) => lo + ((hi - lo) * i) / N);
  const zOf = (x, y) => {
    try {
      const z = f({ x: new C(x, 0), y: new C(y, 0) });
      return Math.abs(z.im) < 1e-9 && Number.isFinite(z.re) ? z.re : NaN;
    } catch (error) {
      return NaN;
    }
  };
  const zs = axis.map(x => axis.map(y => zOf(x, y)));
  const finite = zs.flat().filter(Number.isFinite);
  if (!finite.length) throw new Error('the surface has no real values in this square');
  let zmin = Math.min(...finite), zmax = Math.max(...finite);
  if (zmax - zmin < 1e-9) { zmin -= 1; zmax += 1; }
  // Scale z so the surface is about as tall as the square is wide.
  const zScale = (hi - lo) / (zmax - zmin);
  const az = Math.PI / 4, el = Math.PI / 6;
  const project = (x, y, z) => {
    const cx = x - (lo + hi) / 2, cy = y - (lo + hi) / 2, cz = (z - (zmin + zmax) / 2) * zScale;
    const X = cx * Math.cos(az) - cy * Math.sin(az);
    const Y = cx * Math.sin(az) + cy * Math.cos(az);
    return [X, -(Y * Math.sin(el) + cz * Math.cos(el))];
  };
  const pts = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) if (Number.isFinite(zs[i][j])) pts.push(project(axis[i], axis[j], zs[i][j]));
  const minX = Math.min(...pts.map(p => p[0])), maxX = Math.max(...pts.map(p => p[0]));
  const minY = Math.min(...pts.map(p => p[1])), maxY = Math.max(...pts.map(p => p[1]));
  const scale = Math.min((W - 2 * PAD) / (maxX - minX || 1), (H - 2 * PAD) / (maxY - minY || 1));
  const px = ([X, Y]) => [(PAD + (W - 2 * PAD) / 2 + (X - (minX + maxX) / 2) * scale).toFixed(1), (H / 2 + (Y - (minY + maxY) / 2) * scale + 10).toFixed(1)];
  const colorOf = z => `hsl(${Math.round(240 - 200 * ((z - zmin) / (zmax - zmin)))}, 70%, 45%)`;
  const lines = [];
  const addLine = (cells) => {
    for (let k = 0; k + 1 < cells.length; k++) {
      const [a, b] = [cells[k], cells[k + 1]];
      if (!Number.isFinite(a.z) || !Number.isFinite(b.z)) continue;
      const [x1, y1] = px(project(a.x, a.y, a.z)), [x2, y2] = px(project(b.x, b.y, b.z));
      lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${colorOf((a.z + b.z) / 2)}" stroke-width="1.6"/>`);
    }
  };
  for (let i = 0; i <= N; i++) addLine(axis.map((y, j) => ({ x: axis[i], y, z: zs[i][j] })));
  for (let j = 0; j <= N; j++) addLine(axis.map((x, i) => ({ x, y: axis[j], z: zs[i][j] })));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="100%" height="100%" fill="#ffffff"/>
${lines.join('\n')}
<text x="${W / 2}" y="32" font-size="20" text-anchor="middle" fill="#111827">z = ${esc(expr)}   (x and y from ${+lo.toFixed(6)} to ${+hi.toFixed(6)}; z from ${+zmin.toFixed(3)} to ${+zmax.toFixed(3)})</text>
</svg>`;
}

// Draws whatever the router asked for: a function, an implicit equation, a parametric curve, or a surface.
function svgForSpec(spec) {
  if (spec.kind === 'implicit') return svgForImplicit(spec.lhs, spec.rhs, spec.lo, spec.hi);
  if (spec.kind === 'parametric') return svgForParametric(spec.xExpr, spec.yExpr, spec.lo, spec.hi);
  if (spec.kind === 'surface') return svgForSurface(spec.expr, spec.lo, spec.hi);
  return svgFor(spec.expr, spec.lo, spec.hi);
}

module.exports = { svgFor, svgForSpec, svgForImplicit, svgForParametric, svgForSurface, renderPng, sample };
