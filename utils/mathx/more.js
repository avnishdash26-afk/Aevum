'use strict';
// More maths: statistics, number theory (large integers), exact matrices, eigenvalues, inequalities, and polynomial derivatives.
// Limits are stated in each answer: factoring stops at a time limit, and eigenvalues are numerical.
const E = require('./engine');
const { Q, decimal } = require('./exact');
const { fromAST, ratFromAST, showPoly, variablesIn, Poly } = require('./poly');
const { C, R, absC, add, sub, mul, div } = E;

const fmtNum = x => {
  if (!Number.isFinite(x)) return String(x);
  if (Math.abs(x) >= 1e15 || (Math.abs(x) < 1e-10 && x !== 0)) return x.toExponential(9);
  return String(Number(x.toPrecision(10)));
};

// ---------- statistics ----------
function stats(values) {
  const xs = values.slice().sort((a, b) => a - b);
  const n = xs.length;
  if (!n) return { ok: false, error: 'give at least one number, such as stats 1,2,3' };
  const sum = xs.reduce((s, x) => s + x, 0);
  const mean = sum / n;
  const median = n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
  const counts = new Map();
  for (const x of xs) counts.set(x, (counts.get(x) || 0) + 1);
  const top = Math.max(...counts.values());
  const modes = [...counts].filter(([, c]) => c === top).map(([x]) => x);
  const popVar = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / n;
  const lines = [
    `Count: ${n}`,
    `Sum: ${fmtNum(sum)}`,
    `Mean: ${fmtNum(mean)}`,
    `Median: ${fmtNum(median)}`,
    `Mode: ${top === 1 && n > 1 ? 'none' : modes.map(fmtNum).join(', ')}`,
    `Min: ${fmtNum(xs[0])} · Max: ${fmtNum(xs[n - 1])} · Range: ${fmtNum(xs[n - 1] - xs[0])}`,
    `Population variance: ${fmtNum(popVar)} · standard deviation: ${fmtNum(Math.sqrt(popVar))}`
  ];
  if (n > 1) {
    const sampleVar = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1);
    lines.push(`Sample variance: ${fmtNum(sampleVar)} · standard deviation: ${fmtNum(Math.sqrt(sampleVar))}`);
  }
  const half = Math.floor(n / 2);
  const lower = xs.slice(0, half), upper = xs.slice(n - half);
  const med = arr => (arr.length % 2 ? arr[(arr.length - 1) / 2] : (arr[arr.length / 2 - 1] + arr[arr.length / 2]) / 2);
  if (n >= 2) lines.push(`Quartiles: Q1 ${fmtNum(med(lower))} · Q2 ${fmtNum(median)} · Q3 ${fmtNum(med(upper))}`);
  return { ok: true, text: lines.join('\n') };
}

// ---------- number theory (BigInt, so large numbers are exact) ----------
const mod = (a, m) => ((a % m) + m) % m;
function powMod(b, e, m) {
  let r = 1n; b = mod(b, m);
  while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; }
  return r;
}
const gcdBig = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
function isPrime(n) {
  if (n < 2n) return false;
  const small = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
  for (const p of small) { if (n === p) return true; if (n % p === 0n) return false; }
  let d = n - 1n, s = 0;
  while (d % 2n === 0n) { d /= 2n; s++; }
  // These bases decide primality for every number below 3.3 × 10^24, and are very reliable above it.
  for (const a of small) {
    let x = powMod(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let composite = true;
    for (let r = 1; r < s; r++) { x = (x * x) % n; if (x === n - 1n) { composite = false; break; } }
    if (composite) return false;
  }
  return true;
}
// Pollard's rho with a limit on work. Returns a factor, or null if it gives up.
function rho(n, limit = 200000) {
  if (n % 2n === 0n) return 2n;
  for (let c = 1n; c < 20n; c++) {
    let x = 2n, y = 2n, d = 1n, steps = 0;
    const f = v => (v * v + c) % n;
    while (d === 1n && steps < limit) {
      x = f(x); y = f(f(y));
      d = gcdBig(x > y ? x - y : y - x, n);
      steps++;
    }
    if (d !== 1n && d !== n) return d;
  }
  return null;
}
// Factors n. Returns { factors: Map<prime, count>, rest } where rest is the part that could not be split in time (1n if none).
function factorize(n) {
  const factors = new Map();
  const add1 = (p, k = 1) => factors.set(p, (factors.get(p) || 0) + k);
  let m = n;
  for (let p = 2n; p < 10000n && p * p <= m; p++) {
    while (m % p === 0n) { add1(p); m /= p; }
  }
  let rest = 1n;
  const stack = m > 1n ? [m] : [];
  while (stack.length) {
    const x = stack.pop();
    if (x === 1n) continue;
    if (isPrime(x)) { add1(x); continue; }
    const d = rho(x);
    if (!d) { rest *= x; continue; }
    stack.push(d, x / d);
  }
  return { factors, rest };
}
const showFactors = ({ factors, rest }) => {
  const parts = [...factors].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([p, k]) => (k === 1 ? `${p}` : `${p}^${k}`));
  if (rest > 1n) parts.push(`(a part I could not split in time: ${rest})`);
  return parts.length ? parts.join(' × ') : '1';
};
function totient(n) {
  const { factors, rest } = factorize(n);
  if (rest > 1n) return null;
  let r = n;
  for (const p of factors.keys()) r = r / p * (p - 1n);
  return r;
}
function divisors(n) {
  const { factors, rest } = factorize(n);
  if (rest > 1n) return null;
  let list = [1n];
  for (const [p, k] of factors) {
    const next = [];
    for (const d of list) { let q = 1n; for (let i = 0; i <= k; i++) { next.push(d * q); q *= p; } }
    list = next;
  }
  return list.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
function modInverse(a, m) {
  let [r0, r1] = [mod(a, m), m], [s0, s1] = [1n, 0n];
  while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; }
  if (r0 !== 1n) return null;
  return mod(s0, m);
}
function binomial(n, k) {
  if (k < 0n || k > n) return 0n;
  let r = 1n;
  for (let i = 1n; i <= k; i++) r = r * (n - k + i) / i;
  return r;
}

// ---------- exact matrices (entries are fractions) ----------
function matrixFromText(text, nodeTree) {
  if (!nodeTree || nodeTree.t !== 'mat') throw new Error('a matrix is written like [[1, 2], [3, 4]]');
  const rows = nodeTree.rows.map(r => r.map(e => fromAST(e, []).constantValue()));
  const n = rows.length;
  if (rows.some(r => r.length !== n)) throw new Error('the matrix must be square for this');
  return rows;
}
const qMulQ = (a, b) => new Q(a.n * b.n, a.d * b.d);
const qAddQ = (a, b) => new Q(a.n * b.d + b.n * a.d, a.d * b.d);
const qSubQ = (a, b) => new Q(a.n * b.d - b.n * a.d, a.d * b.d);
const qDivQ = (a, b) => { if (b.n === 0n) throw new Error('division by zero'); return new Q(a.n * b.d, a.d * b.n); };
const showQ = q => (q.d === 1n ? q.n.toString() : `${q.n}/${q.d}`);
const showQM = M => `[${M.map(r => `[${r.map(showQ).join(', ')}]`).join(', ')}]`;

function matrixDet(A) {
  const n = A.length, a = A.map(r => r.slice());
  let d = new Q(1n);
  for (let c = 0; c < n; c++) {
    let p = c;
    while (p < n && a[p][c].n === 0n) p++;
    if (p === n) return new Q(0n);
    if (p !== c) { [a[p], a[c]] = [a[c], a[p]]; d = qMulQ(d, new Q(-1n)); }
    d = qMulQ(d, a[c][c]);
    for (let r = c + 1; r < n; r++) {
      const f = qDivQ(a[r][c], a[c][c]);
      for (let k = c; k < n; k++) a[r][k] = qSubQ(a[r][k], qMulQ(f, a[c][k]));
    }
  }
  return d;
}
function matrixInverse(A) {
  const n = A.length;
  const M = A.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => new Q(i === j ? 1n : 0n))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    while (p < n && M[p][c].n === 0n) p++;
    if (p === n) return null;
    [M[c], M[p]] = [M[p], M[c]];
    const pv = M[c][c];
    M[c] = M[c].map(x => qDivQ(x, pv));
    for (let r = 0; r < n; r++) {
      if (r === c || M[r][c].n === 0n) continue;
      const f = M[r][c];
      M[r] = M[r].map((x, k) => qSubQ(x, qMulQ(f, M[c][k])));
    }
  }
  return M.map(r => r.slice(n));
}
function matrixRank(A) {
  const n = A.length, m = A[0].length;
  const M = A.map(r => r.slice());
  let rank = 0;
  for (let c = 0; c < m && rank < n; c++) {
    let p = rank;
    while (p < n && M[p][c].n === 0n) p++;
    if (p === n) continue;
    [M[rank], M[p]] = [M[p], M[rank]];
    const pv = M[rank][c];
    for (let r = rank + 1; r < n; r++) {
      if (M[r][c].n === 0n) continue;
      const f = qDivQ(M[r][c], pv);
      M[r] = M[r].map((x, k) => qSubQ(x, qMulQ(f, M[rank][k])));
    }
    rank++;
  }
  return rank;
}
// The characteristic polynomial, by the Faddeev–LeVerrier method. Coefficients are fractions, highest power first.
function characteristic(A) {
  const n = A.length;
  const I = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => new Q(i === j ? 1n : 0n)));
  const mm = (X, Y) => X.map((r, i) => Y[0].map((_, j) => r.reduce((s, _x, k) => qAddQ(s, qMulQ(X[i][k], Y[k][j])), new Q(0n))));
  const trace = X => X.reduce((s, r, i) => qAddQ(s, r[i]), new Q(0n));
  const c = new Array(n + 1);
  c[n] = new Q(1n);
  let M = Array.from({ length: n }, () => Array.from({ length: n }, () => new Q(0n)));
  for (let k = 1; k <= n; k++) {
    M = mm(A, M).map((r, i) => r.map((x, j) => qAddQ(x, qMulQ(c[n - k + 1], I[i][j]))));
    const t = trace(mm(A, M));
    c[n - k] = new Q(-t.n * 1n, t.d * BigInt(k));
  }
  return c;
}
// All complex roots of a polynomial with float coefficients (highest power first), by Durand–Kerner.
function roots(coeffs) {
  const lead = coeffs[0];
  const a = coeffs.map(c => new C(c / lead, 0));
  const n = a.length - 1;
  if (n < 1) return [];
  let z = Array.from({ length: n }, (_, i) => new C(Math.cos(i * 2.4 + 0.4) * (1 + i), Math.sin(i * 2.4 + 0.4) * (1 + i)));
  const evalP = x => a.reduce((s, c) => add(mul(s, x), c), new C(0, 0));
  for (let it = 0; it < 2000; it++) {
    let maxStep = 0;
    z = z.map((zi, i) => {
      let den = new C(1, 0);
      for (let j = 0; j < n; j++) if (j !== i) den = mul(den, sub(zi, z[j]));
      const step = div(evalP(zi), den);
      maxStep = Math.max(maxStep, absC(step));
      return sub(zi, step);
    });
    if (maxStep < 1e-14) break;
  }
  return z;
}

// ---------- eigenvalues ----------
function eigenvalues(A) {
  const c = characteristic(A);
  // The characteristic polynomial is stored lowest power first; the root finder wants highest power first.
  const floats = c.slice().reverse().map(q => Number(q.n) / Number(q.d));
  const found = roots(floats);
  const clean = found.map(z => new C(Math.abs(z.re) < 1e-9 ? 0 : z.re, Math.abs(z.im) < 1e-9 ? 0 : z.im));
  // Repeated eigenvalues come out a little apart; roots that close are one value, the average of the group.
  const merged = [];
  for (const z of clean) {
    const same = merged.find(g => Math.hypot(g.z.re - z.re, g.z.im - z.im) < 1e-6);
    if (same) { same.n++; same.sum = new C(same.sum.re + z.re, same.sum.im + z.im); same.z = new C(same.sum.re / same.n, same.sum.im / same.n); }
    else merged.push({ z, n: 1, sum: z });
  }
  const out = merged.map(g => g.z);
  out.sort((p, q) => (p.re - q.re) || (p.im - q.im));
  return out;
}
const showComplex = z => {
  const re = fmtNum(z.re), im = fmtNum(Math.abs(z.im));
  if (z.im === 0) return re;
  const im1 = Math.abs(z.im) === 1 ? '' : im;
  if (z.re === 0) return `${z.im < 0 ? '-' : ''}${im1}i`;
  return `${re} ${z.im < 0 ? '-' : '+'} ${im1}i`;
};

// ---------- inequalities in one unknown ----------
// "x^2 - 4 > 0" gives the set of x, as intervals. Non-strict inequalities include the roots.
function inequality(text) {
  const m = /^(.+?)\s*(<=|>=|≤|≥|<|>)\s*(.+)$/.exec(text);
  if (!m) return { ok: false, error: 'an inequality needs <, >, ≤ or ≥, such as x^2 - 4 > 0' };
  const [, left, op0, right] = m;
  const op = { '≤': '<=', '≥': '>=' }[op0] || op0;
  let tree;
  try {
    tree = E.parse(`(${left})-(${right})`).tree;
  } catch (error) {
    return { ok: false, error: error.message };
  }
  const vars = variablesIn(tree);
  if (vars.length !== 1) return { ok: false, error: 'an inequality needs exactly one unknown, such as x' };
  let p;
  try { p = fromAST(tree, vars); } catch (error) { return { ok: false, error: 'only polynomial inequalities are solved for now' }; }
  const deg = p.totalDegree();
  if (deg < 1) return { ok: false, error: 'the inequality has no unknown in it' };
  const coeffs = [];
  for (let d = deg; d >= 0; d--) {
    const key = String(d);
    const q = p.t.get(key) || new Q(0n);
    coeffs.push(Number(q.n) / Number(q.d));
  }
  const rs = roots(coeffs).filter(z => Math.abs(z.im) < 1e-7).map(z => z.re).sort((a, b) => a - b);
  const distinct = rs.filter((r, i) => i === 0 || Math.abs(r - rs[i - 1]) > 1e-7);
  const evalAt = x => coeffs.reduce((s, c) => s * x + c, 0);
  const holds = v => (op === '<' ? v < 0 : op === '>' ? v > 0 : op === '<=' ? v <= 0 : v >= 0);
  const bounds = [-Infinity, ...distinct, Infinity];
  const pieces = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const lo = bounds[i], hi = bounds[i + 1];
    const probe = lo === -Infinity && hi === Infinity ? 0 : lo === -Infinity ? hi - 1 : hi === Infinity ? lo + 1 : (lo + hi) / 2;
    if (holds(evalAt(probe))) pieces.push({ lo, hi, closedLo: false, closedHi: false });
  }
  // The roots themselves satisfy non-strict inequalities.
  if (op === '<=' || op === '>=') {
    for (const r of distinct) {
      const onlyRoot = { lo: r, hi: r, closedLo: true, closedHi: true, point: true };
      pieces.push(onlyRoot);
    }
  }
  const merged = mergeIntervals(pieces);
  if (!merged.length) return { ok: true, text: '∅ (no solution)' };
  const show = iv => {
    if (iv.point) return `{${fmtNum(iv.lo)}}`;
    const l = iv.lo === -Infinity ? '(-∞' : `${iv.closedLo ? '[' : '('}${fmtNum(iv.lo)}`;
    const h = iv.hi === Infinity ? '∞)' : `${fmtNum(iv.hi)}${iv.closedHi ? ']' : ')'}`;
    return `${l}, ${h}`;
  };
  return { ok: true, text: merged.map(show).join(' ∪ ') };
}
function mergeIntervals(list) {
  const sorted = list.slice().sort((a, b) => (a.lo - b.lo) || (a.hi - b.hi));
  const out = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && (last.hi > iv.lo || (last.hi === iv.lo && (last.closedHi || iv.closedLo)))) {
      if (iv.hi > last.hi || (iv.hi === last.hi && iv.closedHi)) { last.hi = iv.hi; last.closedHi = iv.closedHi; }
      last.point = false;
    } else out.push({ ...iv });
  }
  return out;
}

// ---------- derivatives ----------
// The exact derivative of a polynomial in one letter.
function derivative(text) {
  let tree;
  try { tree = E.parse(text).tree; } catch (error) { return { ok: false, error: error.message }; }
  const vars = variablesIn(tree);
  if (vars.length > 1) return { ok: false, error: 'the derivative is only exact for one letter' };
  const v = vars[0] || 'x';
  let p;
  try { p = fromAST(tree, [v]); } catch (error) { return { ok: false, error: 'only polynomials have an exact derivative here' }; }
  const d = new Poly(1);
  for (const [k, q] of p.t) {
    const e = Number(k);
    if (e === 0) continue;
    const key = String(e - 1);
    d.t.set(key, new Q(q.n * BigInt(e), q.d));
  }
  for (const [k, q] of [...d.t]) if (q.n === 0n) d.t.delete(k);
  return { ok: true, text: `d/d${v} = ${showPoly(d, [v])}` };
}

module.exports = {
  stats, isPrime, factorize, showFactors, totient, divisors, modInverse, powMod, binomial, gcdBig,
  matrixFromText, matrixDet, matrixInverse, matrixRank, characteristic, eigenvalues, showComplex, showQM, showQ,
  inequality, derivative, fmtNum
};
