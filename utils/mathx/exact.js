'use strict';
// Exact arithmetic for whole numbers, decimals and fractions, using BigInt. The evaluator tries this first.
// Anything it cannot do exactly (π, logs, integrals, unknown names, approximate symbols) falls back to the numeric engine.
const E = require('./engine');
const { C, R, Vec, Mat, MathError, fail } = E;

class NotExact extends Error {}
const notExact = msg => { throw new NotExact(msg); };

const absB = x => (x < 0n ? -x : x);
const gcdB = (a, b) => { a = absB(a); b = absB(b); while (b) { [a, b] = [b, a % b]; } return a; };

// A fraction n/d in lowest terms, with d > 0.
class Q {
  constructor(n, d = 1n) {
    if (d === 0n) fail('division by zero');
    if (d < 0n) { n = -n; d = -d; }
    const g = gcdB(n, d) || 1n;
    this.n = n / g;
    this.d = d / g;
  }
}
const qAdd = (a, b) => new Q(a.n * b.d + b.n * a.d, a.d * b.d);
const qSub = (a, b) => new Q(a.n * b.d - b.n * a.d, a.d * b.d);
const qMul = (a, b) => new Q(a.n * b.n, a.d * b.d);
const qDiv = (a, b) => { if (b.n === 0n) fail('division by zero'); return new Q(a.n * b.d, a.d * b.n); };
const qPow = (a, e) => {
  if (e.d !== 1n) notExact('fractional power');
  const k = e.n;
  if (k > 1000n || k < -1000n) notExact('power too large');
  const m = absB(k);
  const N = a.n ** m, D = a.d ** m;
  if (k < 0n) {
    if (N === 0n) fail('0 raised to a negative power');
    return new Q(D, N);
  }
  return new Q(N, D);
};
const qCmp = (a, b) => { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; };
const qApprox = q => Number(q.n) / Number(q.d);
const shortDecimal = v => (Number.isFinite(v) ? String(Number(v.toPrecision(10))) : String(v));

// A decimal such as 12 or 0.25 is exact. Anything with an exponent or a sign is left to the numeric engine.
function decimal(src) {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(src || ''));
  if (!m) notExact('not a plain decimal');
  const frac = m[2] || '';
  return new Q(BigInt(m[1] + frac), 10n ** BigInt(frac.length));
}

function isqrt(n) {
  if (n < 2n) return n;
  let x = n, y = (x + 1n) / 2n;
  while (y < x) { x = y; y = (x + n / x) / 2n; }
  return x;
}

function factorial(n) {
  let r = 1n;
  for (let k = 2n; k <= n; k++) r *= k;
  return r;
}

// Exact determinant of a square matrix of fractions (up to 4 by 4, like the numeric one).
function qDet(rows) {
  const n = rows.length;
  if (rows.some(r => r.length !== n)) fail('det needs a square matrix');
  if (n > 4) fail('det works for matrices up to 4 by 4');
  const a = rows.map(r => r.slice());
  let d = new Q(1n);
  for (let c = 0; c < n; c++) {
    let p = c;
    while (p < n && a[p][c].n === 0n) p++;
    if (p === n) return new Q(0n);
    if (p !== c) { [a[p], a[c]] = [a[c], a[p]]; d = qMul(d, new Q(-1n)); }
    d = qMul(d, a[c][c]);
    for (let r = c + 1; r < n; r++) {
      const f = qDiv(a[r][c], a[c][c]);
      for (let k = c; k < n; k++) a[r][k] = qSub(a[r][k], qMul(f, a[c][k]));
    }
  }
  return d;
}

const isQ = x => x instanceof Q;
const isQVec = x => Array.isArray(x) && x.every(isQ) && x.kind === 'vec';
const vecOfQ = items => Object.assign(items, { kind: 'vec' });
const matOfQ = rows => Object.assign(rows, { kind: 'mat' });
const isQMat = x => Array.isArray(x) && x.kind === 'mat';

// Evaluates the parsed tree exactly. Returns a Q, a vector or matrix of Q, or a boolean. Throws NotExact if it cannot.
function ev(node) {
  switch (node.t) {
    case 'num': return decimal(node.src);
    case 'group': return ev(node.e);
    case 'neg': {
      const v = ev(node.e);
      if (isQ(v)) return new Q(-v.n, v.d);
      if (isQVec(v)) return vecOfQ(v.map(x => new Q(-x.n, x.d)));
      notExact('negation');
      break;
    }
    case 'vec': return vecOfQ(node.items.map(i => { const v = ev(i); if (!isQ(v)) notExact('vector item'); return v; }));
    case 'mat': return matOfQ(node.rows.map(r => r.map(i => { const v = ev(i); if (!isQ(v)) notExact('matrix item'); return v; })));
    case 'fact': {
      const v = ev(node.e);
      if (!isQ(v) || v.d !== 1n || v.n < 0n || v.n > 170n) notExact('factorial');
      return new Q(factorial(v.n));
    }
    case 'call': return callExact(node);
    case 'bin': return binExact(node);
    default: notExact(`not exact: ${node.t}`);
  }
  return null;
}

function callExact(node) {
  const args = node.args.map(a => ev(a));
  const [a, b] = args;
  switch (node.name) {
    case 'abs':
      if (args.length !== 1 || !isQ(a)) notExact('abs');
      return new Q(absB(a.n), a.d);
    case 'floor':
    case 'ceil': {
      if (args.length !== 1 || !isQ(a)) notExact(node.name);
      const q = a.n / a.d; // BigInt division truncates toward zero
      const floor = a.n < 0n && q * a.d !== a.n ? q - 1n : q;
      if (node.name === 'floor') return new Q(floor);
      return new Q(floor + (a.d === 1n ? 0n : 1n));
    }
    case 'gcd':
    case 'lcm':
    case 'mod': {
      if (args.length !== 2 || !isQ(a) || !isQ(b) || a.d !== 1n || b.d !== 1n) notExact(node.name);
      if (node.name === 'mod') {
        if (b.n === 0n) fail('mod by zero');
        const r = a.n % absB(b.n);
        return new Q(r < 0n ? r + absB(b.n) : r);
      }
      const g = gcdB(a.n, b.n);
      if (node.name === 'gcd') return new Q(g);
      return new Q(a.n === 0n || b.n === 0n ? 0n : absB(a.n * b.n) / g);
    }
    case 'sqrt': {
      if (args.length !== 1 || !isQ(a) || a.d !== 1n || a.n < 0n) notExact('sqrt');
      const r = isqrt(a.n);
      if (r * r !== a.n) notExact('not a perfect square');
      return new Q(r);
    }
    case 'det': {
      if (args.length !== 1 || !isQMat(a)) notExact('det');
      return qDet(a.map(row => row.slice()));
    }
    default:
      notExact(`not exact: ${node.name}`);
  }
  return null;
}

function binExact(node) {
  const op = (node.op === '×' || node.op === '·') ? '*' : node.op;
  const a = ev(node.a), b = ev(node.b);
  if (isQ(a) && isQ(b)) {
    switch (op) {
      case '+': return qAdd(a, b);
      case '-': return qSub(a, b);
      case '*': return qMul(a, b);
      case '/': return qDiv(a, b);
      case '^': return qPow(a, b);
      case '=': return qCmp(a, b) === 0;
      case '≠': return qCmp(a, b) !== 0;
      case '<': return qCmp(a, b) < 0;
      case '>': return qCmp(a, b) > 0;
      case '≤': return qCmp(a, b) <= 0;
      case '≥': return qCmp(a, b) >= 0;
      default: notExact(`not exact: ${op}`);
    }
  }
  if (isQVec(a) && isQVec(b) && (op === '+' || op === '-')) {
    if (a.length !== b.length) fail('vectors must have the same length');
    return vecOfQ(a.map((x, i) => (op === '+' ? qAdd(x, b[i]) : qSub(x, b[i]))));
  }
  if ((isQVec(a) || isQMat(a)) && isQ(b) && (op === '*' || op === '/')) {
    const f = op === '*' ? (x => qMul(x, b)) : (x => qDiv(x, b));
    if (isQVec(a)) return vecOfQ(a.map(f));
    return matOfQ(a.map(r => r.map(f)));
  }
  if (isQ(a) && (isQVec(b) || isQMat(b)) && op === '*') {
    if (isQVec(b)) return vecOfQ(b.map(x => qMul(x, a)));
    return matOfQ(b.map(r => r.map(x => qMul(x, a))));
  }
  notExact('not exact');
  return null;
}

// The text for an exact result: a fraction shows its decimal approximation too.
function qText(q) {
  if (q.d === 1n) return q.n.toString();
  return `${q.n}/${q.d} ≈ ${shortDecimal(qApprox(q))}`;
}
const plainQ = q => (q.d === 1n ? q.n.toString() : `${q.n}/${q.d}`);

function exactText(x) {
  if (typeof x === 'boolean') return x ? 'true' : 'false';
  if (isQ(x)) return qText(x);
  if (isQVec(x)) return `(${x.map(plainQ).join(', ')})`;
  if (isQMat(x)) return `[${x.map(r => `[${r.map(plainQ).join(', ')}]`).join(', ')}]`;
  return String(x);
}

// The numeric value of an exact result, in the engine's types, so the rest of the code can use it.
function toEngineValue(x) {
  if (typeof x === 'boolean') return x;
  if (isQ(x)) return R(qApprox(x));
  if (isQVec(x)) return new Vec(x.map(q => R(qApprox(q))));
  return new Mat(x.map(r => r.map(q => R(qApprox(q)))));
}

// Tries the exact route. Returns { ok, text, value, exact: true } or null if the formula needs the numeric engine.
function tryExact(tree) {
  let x;
  try {
    x = ev(tree);
  } catch (error) {
    if (error instanceof NotExact) return null;
    throw error;
  }
  return { ok: true, text: exactText(x), value: toEngineValue(x), exact: true };
}

module.exports = { tryExact, Q, decimal, isqrt };
