'use strict';
// Exact polynomials with fraction coefficients, in any number of variables.
// Used for simplifying, for reading equations as polynomials, and for finding how far roots can be.
// Anything that is not a polynomial is reported as NotPoly, never guessed.
const E = require('./engine');
const { Q, decimal } = require('./exact');

class NotPoly extends Error {}
const notPoly = msg => { throw new NotPoly(msg); };

const qAdd = (a, b) => new Q(a.n * b.d + b.n * a.d, a.d * b.d);
const qMul = (a, b) => new Q(a.n * b.n, a.d * b.d);
const qNeg = a => new Q(-a.n, a.d);
const qDivQ = (a, b) => { if (b.n === 0n) throw new E.MathError('division by zero'); return new Q(a.n * b.d, a.d * b.n); };
const showAbs = q => (q.d === 1n ? q.n.toString() : `(${q.n}/${q.d})`);

const keyOf = e => e.join(',');
const expsOf = k => k.split(',').map(Number);
const zeroKey = n => keyOf(new Array(n).fill(0));
const degreeOf = k => expsOf(k).reduce((s, x) => s + x, 0);

// Names that are not unknowns: constants and function names.
const CONSTANT_NAMES = new Set(['pi', 'tau', 'gamma', 'phi', 'e', 'i', 'inf']);
const FUNCTION_NAMES = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'coth', 'sech', 'csch', 'log', 'ln', 'exp', 'abs', 'floor', 'ceil', 'round', 'sqrt', 'cbrt', 'fourthroot', 'erf',
  'gamma', 'zeta', 'Γ', 'ζ', 'det', 'gcd', 'lcm', 'mod', 'min', 'max', 'angle', 'dot', 'lim', 'angleAt', 'triangle', 'quad', 'circle']);

// The names of unknowns in a parsed formula, in the order they first appear.
function variablesIn(tree) {
  const found = [];
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (node.t === 'var' && !CONSTANT_NAMES.has(node.name) && !FUNCTION_NAMES.has(node.name) && !found.includes(node.name)) found.push(node.name);
    for (const key of Object.keys(node)) if (key !== 'src') visit(node[key]);
  };
  visit(tree);
  return found;
}

class Poly {
  constructor(n, terms = new Map()) { this.n = n; this.t = terms; }
  static put(p, key, q) { if (q.n === 0n) p.t.delete(key); else p.t.set(key, q); }
  static constant(n, q) { const p = new Poly(n); if (q.n !== 0n) p.t.set(zeroKey(n), q); return p; }
  static variable(n, i) { const e = new Array(n).fill(0); e[i] = 1; const p = new Poly(n); p.t.set(keyOf(e), new Q(1n)); return p; }
  add(o) {
    const r = new Poly(this.n, new Map(this.t));
    for (const [k, q] of o.t) { const cur = r.t.get(k); Poly.put(r, k, cur ? qAdd(cur, q) : q); }
    return r;
  }
  neg() { const r = new Poly(this.n); for (const [k, q] of this.t) r.t.set(k, qNeg(q)); return r; }
  sub(o) { return this.add(o.neg()); }
  mul(o) {
    const r = new Poly(this.n);
    for (const [k1, q1] of this.t) for (const [k2, q2] of o.t) {
      const a = expsOf(k1), b = expsOf(k2);
      const k = keyOf(a.map((x, i) => x + b[i]));
      const p = qMul(q1, q2);
      const cur = r.t.get(k);
      Poly.put(r, k, cur ? qAdd(cur, p) : p);
    }
    return r;
  }
  pow(k) { let r = Poly.constant(this.n, new Q(1n)); for (let i = 0; i < k; i++) r = r.mul(this); return r; }
  scale(q) { const r = new Poly(this.n); for (const [k, c] of this.t) Poly.put(r, k, qMul(c, q)); return r; }
  totalDegree() { let d = -1; for (const k of this.t.keys()) d = Math.max(d, degreeOf(k)); return d; }
  isConstant() { return this.totalDegree() <= 0; }
  constantValue() { return this.t.get(zeroKey(this.n)) || new Q(0n); }
}

// The polynomial for a parsed formula over the given variables. Throws NotPoly if it is not one.
function fromAST(node, vars) {
  const n = vars.length;
  switch (node.t) {
    case 'num': {
      let q;
      try { q = decimal(node.src); } catch (error) { notPoly('only plain decimal numbers can be used here'); }
      return Poly.constant(n, q);
    }
    case 'var': {
      const i = vars.indexOf(node.name);
      if (i < 0) notPoly(`"${node.name}" is not one of the unknowns`);
      return Poly.variable(n, i);
    }
    case 'group': return fromAST(node.e, vars);
    case 'neg': return fromAST(node.e, vars).neg();
    case 'bin': {
      const op = (node.op === '×' || node.op === '·') ? '*' : node.op;
      if (op === '^') {
        if (node.b.t !== 'num' || !Number.isInteger(node.b.v) || node.b.v < 0 || node.b.v > 60) notPoly('a power must be a whole number from 0 to 60');
        return fromAST(node.a, vars).pow(node.b.v);
      }
      if (op === '/') {
        const d = fromAST(node.b, vars);
        if (!d.isConstant()) notPoly('dividing by an unknown is not a polynomial');
        const c = d.constantValue();
        if (c.n === 0n) throw new E.MathError('division by zero');
        return fromAST(node.a, vars).scale(new Q(c.d, c.n));
      }
      const a = fromAST(node.a, vars), b = fromAST(node.b, vars);
      if (op === '+') return a.add(b);
      if (op === '-') return a.sub(b);
      if (op === '*') return a.mul(b);
      notPoly(`"${node.op}" is not a polynomial operation`);
      break;
    }
    default: notPoly('this is not a polynomial');
  }
  return null;
}

// A formula as numerator and denominator polynomials, so fractions can be cancelled.
function ratFromAST(node, vars) {
  const n = vars.length;
  switch (node.t) {
    case 'group': return ratFromAST(node.e, vars);
    case 'neg': { const [p, q] = ratFromAST(node.e, vars); return [p.neg(), q]; }
    case 'bin': {
      const op = (node.op === '×' || node.op === '·') ? '*' : node.op;
      if (op === '^') {
        if (node.b.t !== 'num' || !Number.isInteger(node.b.v) || node.b.v < 0 || node.b.v > 60) notPoly('a power must be a whole number from 0 to 60');
        const [p, q] = ratFromAST(node.a, vars);
        return [p.pow(node.b.v), q.pow(node.b.v)];
      }
      const [pa, qa] = ratFromAST(node.a, vars);
      const [pb, qb] = ratFromAST(node.b, vars);
      if (op === '/') { if (pb.t.size === 0) throw new E.MathError('division by zero'); return [pa.mul(qb), qa.mul(pb)]; }
      if (op === '+') return [pa.mul(qb).add(pb.mul(qa)), qa.mul(qb)];
      if (op === '-') return [pa.mul(qb).sub(pb.mul(qa)), qa.mul(qb)];
      if (op === '*') return [pa.mul(pb), qa.mul(qb)];
      notPoly(`"${node.op}" is not an algebra operation`);
      break;
    }
    default: return [fromAST(node, vars), Poly.constant(n, new Q(1n))];
  }
  return null;
}

// Shows a polynomial the way people write it: 3x^2 - 5x + 6, highest powers first.
function showPoly(p, vars) {
  if (p.t.size === 0) return '0';
  const terms = [...p.t.entries()].sort(([ka], [kb]) => {
    const a = expsOf(ka), b = expsOf(kb);
    if (degreeOf(ka) !== degreeOf(kb)) return degreeOf(kb) - degreeOf(ka);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i];
    return 0;
  });
  let out = '';
  terms.forEach(([k, q], idx) => {
    const e = expsOf(k);
    const mono = e.map((x, i) => (x === 0 ? '' : vars[i] + (x > 1 ? `^${x}` : ''))).join('');
    const neg = q.n < 0n;
    const absQ = new Q(neg ? -q.n : q.n, q.d);
    let body;
    if (mono === '') body = showAbs(absQ);
    else if (absQ.n === 1n && absQ.d === 1n) body = mono;
    else body = showAbs(absQ) + mono;
    if (idx === 0) out += neg ? `-${body}` : body;
    else out += neg ? ` - ${body}` : ` + ${body}`;
  });
  return out;
}

// A polynomial in brackets when it has more than one term, so 1/(x + 1) and (x^2 - 1)/(x - 1) read correctly.
const wrap = (p, vars) => (p.t.size <= 1 ? showPoly(p, vars) : `(${showPoly(p, vars)})`);

// One-variable polynomials as arrays of fractions, lowest power first.
function toArr(p) {
  if (p.n !== 1) notPoly('only one unknown can be cancelled');
  let top = 0;
  for (const k of p.t.keys()) top = Math.max(top, expsOf(k)[0]);
  const arr = new Array(top + 1).fill(null).map(() => new Q(0n));
  for (const [k, q] of p.t) arr[expsOf(k)[0]] = q;
  return arr;
}
const fromArr = arr => {
  const p = new Poly(1);
  arr.forEach((q, i) => Poly.put(p, keyOf([i]), q));
  return p;
};
const arrTrim = a => { let k = a.length; while (k > 0 && a[k - 1].n === 0n) k--; return a.slice(0, k); };
function arrRem(a, b) {
  const r = a.slice(), bl = b.length, lead = b[bl - 1];
  for (;;) {
    const t = arrTrim(r);
    r.length = 0;
    r.push(...t);
    if (r.length < bl) return r;
    const f = qDivQ(r[r.length - 1], lead), shift = r.length - bl;
    for (let i = 0; i < bl; i++) r[i + shift] = qAdd(r[i + shift], qNeg(qMul(f, b[i])));
  }
}
function arrGcd(a, b) {
  let x = arrTrim(a), y = arrTrim(b);
  while (y.length) { const r = arrRem(x, y); x = y; y = arrTrim(r); }
  const lead = x[x.length - 1];
  return x.map(c => qDivQ(c, lead));
}
function arrQuot(a, b) {
  const r = arrTrim(a).slice(), bl = b.length;
  const q = new Array(Math.max(0, r.length - bl + 1)).fill(null).map(() => new Q(0n));
  let cur = r;
  while (cur.length >= bl) {
    const shift = cur.length - bl, f = qDivQ(cur[cur.length - 1], b[bl - 1]);
    q[shift] = f;
    for (let i = 0; i < bl; i++) cur[i + shift] = qAdd(cur[i + shift], qNeg(qMul(f, b[i])));
    cur = arrTrim(cur);
  }
  return q;
}

// Simplifies a formula with letters in it: expands, collects like terms, and cancels common factors when there is one unknown.
// Returns { ok, text } or { ok: false, error }.
function simplify(text) {
  let tree;
  try { tree = E.parse(text).tree; } catch (error) { return { ok: false, error: error.message }; }
  const vars = variablesIn(tree);
  if (!vars.length) return { ok: false, error: 'there are no letters to simplify; use the calculator instead' };
  try {
    const [p, q] = ratFromAST(tree, vars);
    if (q.isConstant()) {
      const c = q.constantValue();
      if (c.n === 0n) return { ok: false, error: 'division by zero' };
      return { ok: true, text: showPoly(p.scale(new Q(c.d, c.n)), vars) };
    }
    if (vars.length === 1) {
      const a = toArr(p), b = toArr(q);
      const g = arrGcd(a, b);
      if (g.length > 1) {
        const num = fromArr(arrQuot(a, g)), den = fromArr(arrQuot(b, g));
        if (den.isConstant()) {
          const c = den.constantValue();
          return { ok: true, text: showPoly(num.scale(new Q(c.d, c.n)), vars) };
        }
        return { ok: true, text: `${wrap(num, vars)}/${wrap(den, vars)}` };
      }
    }
    // A single term over a single term cancels every letter they share.
    if (p.t.size === 1 && q.t.size === 1) {
      const [kp, cp] = [...p.t][0];
      const [kq, cq] = [...q.t][0];
      const ep = expsOf(kp), eq = expsOf(kq);
      const diff = ep.map((x, i) => x - eq[i]);
      const numE = diff.map(d => Math.max(d, 0)), denE = diff.map(d => Math.max(-d, 0));
      const coef = new Q(cp.n * cq.d, cp.d * cq.n);
      const mono = e => e.map((x, i) => (x === 0 ? '' : vars[i] + (x > 1 ? `^${x}` : ''))).join('');
      const numMono = mono(numE), denMono = mono(denE);
      const absN = coef.n < 0n ? -coef.n : coef.n;
      const sign = coef.n < 0n ? '-' : '';
      const numCoef = absN === 1n && numMono ? '' : `${absN}`;
      const numText = `${sign}${numCoef}${numMono}` || '1';
      const denCoef = coef.d === 1n ? '' : `${coef.d}`;
      const denText = `${denCoef}${denMono}`;
      if (!denText) return { ok: true, text: numText };
      return { ok: true, text: `${numText}/${denText}` };
    }
    const note = vars.length > 1 ? ' (common factors are cancelled for one letter only)' : '';
    return { ok: true, text: `${wrap(p, vars)}/${wrap(q, vars)}${note}` };
  } catch (error) {
    if (error instanceof NotPoly || error instanceof E.MathError) return { ok: false, error: error.message };
    throw error;
  }
}

// The polynomial for "lhs = rhs" in one unknown, or null if it is not one.
function polyOfEquation(lhsTree, rhsTree, varName) {
  try {
    return fromAST(lhsTree, [varName]).sub(fromAST(rhsTree, [varName]));
  } catch (error) {
    if (error instanceof NotPoly || error instanceof E.MathError) return null;
    throw error;
  }
}

// Cauchy's bound: every root of a one-unknown polynomial with real or complex roots lies within this distance of 0.
function cauchyBound(p) {
  const a = toArr(p);
  if (a.length < 2) return null;
  const lead = a[a.length - 1];
  const leadV = Number(lead.n) / Number(lead.d);
  let m = 0;
  for (let i = 0; i < a.length - 1; i++) m = Math.max(m, Math.abs((Number(a[i].n) / Number(a[i].d)) / leadV));
  return 1 + m;
}

module.exports = { simplify, fromAST, ratFromAST, showPoly, polyOfEquation, cauchyBound, variablesIn, NotPoly, Poly, Q };
