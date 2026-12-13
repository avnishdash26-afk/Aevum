'use strict';
// Trig and log identities, applied to a formula before it is simplified. Only exact, well-known rules are used.
//   sin²u + cos²u = 1,  1 - sin²u = cos²u,  1 - cos²u = sin²u
//   sin(-u) = -sin(u),  cos(-u) = cos(u),  sin(0) = 0,  cos(0) = 1
//   ln(eᵘ) = u,  e^(ln u) = u,  ln(a·b) = ln a + ln b,  ln(aᵇ) = b·ln a
// Products and sums are expanded, not factored back. A formula with no rule that applies comes back unchanged.
const E = require('./engine');
const { compileNumeric } = require('./evaluator');

const PREC = { '⇔': 1, '→': 1, '↔': 1, '⇒': 2, '∨': 3, '∧': 4, '=': 5, '≠': 5, '≈': 5, '≡': 5, '<': 5, '>': 5, '≤': 5, '≥': 5,
  '+': 6, '-': 6, '*': 7, '/': 7, '×': 7, '·': 7, '^': 9 };
const num = v => (Number.isFinite(v) ? String(v) : 'inf');

// Prints a parsed formula back as text, with brackets only where they are needed.
function show(node) {
  switch (node.t) {
    case 'num': return node.src || num(node.v);
    case 'var': return node.name;
    case 'group': return `(${show(node.e)})`;
    case 'neg': return `-${wrapFor(node.e, 8)}`;
    case 'call': return `${node.name}(${node.args.map(show).join(', ')})`;
    case 'bin': {
      const op = node.op === '×' || node.op === '·' ? '*' : node.op;
      const p = PREC[op] ?? 5;
      const left = wrapFor(node.a, op === '^' ? p + 1 : p);
      const right = wrapFor(node.b, op === '^' ? p : p + 1);
      if (op === '^') return `${left}^${right}`;
      return `${left} ${op === '*' ? '*' : op} ${right}`;
    }
    default: throw new Error(`cannot print ${node.t}`);
  }
}
function wrapFor(node, minPrec) {
  const own = node.t === 'bin' ? (PREC[node.op === '×' || node.op === '·' ? '*' : node.op] ?? 5) : node.t === 'neg' ? 8 : 10;
  const text = show(node);
  return own < minPrec ? `(${text})` : text;
}

// Exact values of sin and cos at angles that are multiples of 30° or 45°, as written numbers: 1/2, sqrt(3)/2, and so on.
const SIN_EXACT = { 0: '0', 30: '1/2', 45: 'sqrt(2)/2', 60: 'sqrt(3)/2', 90: '1' };
function exactTrig(name, arg) {
  if (!['sin', 'cos'].includes(name)) return null;
  let rad;
  try {
    rad = compileNumeric(show(arg))({}).re;
  } catch (error) {
    return null;
  }
  const deg = rad * 180 / Math.PI;
  const d0 = Math.round(deg);
  if (Math.abs(deg - d0) > 1e-9) return null;
  let d = ((d0 % 360) + 360) % 360;
  if (name === 'cos') d = (d + 90) % 360;
  // Reduce to 0..90 with the sign of the quadrant.
  let sign = 1;
  if (d > 180) { d -= 180; sign = -sign; }
  if (d > 90) d = 180 - d;
  const base = SIN_EXACT[d];
  if (base === undefined) return null;
  const text = base === '0' ? '0' : base.includes('/') && !base.startsWith('sqrt') ? base : base;
  const node = { t: 'num', v: 0, src: text };
  if (text === '0') return { t: 'num', v: 0, src: '0' };
  if (text === '1') return { t: 'num', v: sign, src: String(sign) };
  let parsed;
  try { parsed = E.parse(text).tree; } catch (error) { return null; }
  return sign === 1 ? parsed : { t: 'neg', e: { t: 'group', e: parsed } };
}

// The signed terms of a sum: [{ sign, node }].
function termsOf(node, sign = 1) {
  if (node.t === 'group') return termsOf(node.e, sign);
  if (node.t === 'bin' && node.op === '+') return [...termsOf(node.a, sign), ...termsOf(node.b, sign)];
  if (node.t === 'bin' && node.op === '-') return [...termsOf(node.a, sign), ...termsOf(node.b, -sign)];
  if (node.t === 'neg') return termsOf(node.e, -sign);
  return [{ sign, node }];
}
const isCall = (node, name) => node.t === 'call' && node.name === name && node.args.length === 1;
const isSquareOf = (node, name) => node.t === 'bin' && node.op === '^' && node.b.t === 'num' && node.b.v === 2 && isCall(node.a, name) ? node.a.args[0] : null;
const isNum = (node, v) => node.t === 'num' && node.v === v;

// Rewrites one node, after its children have been rewritten.
function rewrite(node) {
  if (node.t === 'group') return rewrite(node.e);
  if (node.t === 'neg') {
    const inner = rewrite(node.e);
    return { t: 'neg', e: inner };
  }
  if (node.t === 'bin') {
    const a = rewrite(node.a), b = rewrite(node.b);
    if (node.op === '+' || node.op === '-') return sumOf({ ...node, a, b });
    if (node.op === '/') {
      // A fraction over itself is 1, and whole numbers divide to a whole number when they can.
      if (show(a) === show(b)) return { t: 'num', v: 1, src: '1' };
      if (a.t === 'num' && b.t === 'num' && b.v !== 0 && Number.isInteger(a.v / b.v)) return { t: 'num', v: a.v / b.v, src: String(a.v / b.v) };
    }
    return { ...node, a, b };
  }
  if (node.t === 'call') {
    const args = node.args.map(rewrite);
    const u = args[0];
    const exact = exactTrig(node.name, u);
    if (exact) return exact;
    // tan, sec, csc and cot are written with sin and cos, and the result is simplified again.
    if (node.name === 'tan') return rewrite({ t: 'bin', op: '/', a: { t: 'call', name: 'sin', args: [u] }, b: { t: 'call', name: 'cos', args: [u] } });
    if (node.name === 'sec') return rewrite({ t: 'bin', op: '/', a: { t: 'num', v: 1, src: '1' }, b: { t: 'call', name: 'cos', args: [u] } });
    if (node.name === 'csc') return rewrite({ t: 'bin', op: '/', a: { t: 'num', v: 1, src: '1' }, b: { t: 'call', name: 'sin', args: [u] } });
    if (node.name === 'cot') return rewrite({ t: 'bin', op: '/', a: { t: 'call', name: 'cos', args: [u] }, b: { t: 'call', name: 'sin', args: [u] } });
    // Double angles: sin(2u) = 2 sin u cos u, cos(2u) = cos²u - sin²u.
    if (u.t === 'bin' && u.op === '*' && u.a.t === 'num' && u.a.v === 2) {
      const w = u.b;
      if (node.name === 'sin') return { t: 'bin', op: '*', a: { t: 'bin', op: '*', a: { t: 'num', v: 2, src: '2' }, b: { t: 'call', name: 'sin', args: [w] } }, b: { t: 'call', name: 'cos', args: [w] } };
      if (node.name === 'cos') return { t: 'bin', op: '-', a: { t: 'bin', op: '^', a: { t: 'call', name: 'cos', args: [w] }, b: { t: 'num', v: 2, src: '2' } }, b: { t: 'bin', op: '^', a: { t: 'call', name: 'sin', args: [w] }, b: { t: 'num', v: 2, src: '2' } } };
    }
    if (node.name === 'sin' && u.t === 'neg') return { t: 'neg', e: { t: 'call', name: 'sin', args: [u.e] } };
    if (node.name === 'cos' && u.t === 'neg') return { t: 'call', name: 'cos', args: [u.e] };
    if (node.name === 'sin' && isNum(u, 0)) return { t: 'num', v: 0, src: '0' };
    if (node.name === 'cos' && isNum(u, 0)) return { t: 'num', v: 1, src: '1' };
    if ((node.name === 'ln' || node.name === 'log') && u.t === 'bin' && u.op === '*') {
      return sumOf({ t: 'bin', op: '+', a: { t: 'call', name: node.name, args: [u.a] }, b: { t: 'call', name: node.name, args: [u.b] } });
    }
    if (node.name === 'ln' && u.t === 'var' && u.name === 'e') return { t: 'num', v: 1, src: '1' };
    if (node.name === 'ln' && u.t === 'bin' && u.op === '^' && u.a.t === 'var' && u.a.name === 'e') return u.b;
    if ((node.name === 'ln') && u.t === 'bin' && u.op === '^') {
      return { t: 'bin', op: '*', a: u.b, b: { t: 'call', name: 'ln', args: [u.a] } };
    }
    if (node.name === 'ln' && u.t === 'call' && u.name === 'exp') return u.args[0];
    if (node.name === 'exp' && u.t === 'call' && u.name === 'ln') return u.args[0];
    return { ...node, args };
  }
  return node;
}

// Combines the terms of a sum with the Pythagorean identities, then rebuilds it.
function sumOf(node) {
  let terms = termsOf(node);
  const usedSin = new Set(), usedCos = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < terms.length && !changed; i++) {
      for (let j = 0; j < terms.length && !changed; j++) {
        if (i === j) continue;
        const ti = terms[i], tj = terms[j];
        // sin²u + cos²u = 1
        if (ti.sign === 1 && tj.sign === 1) {
          const s = isSquareOf(ti.node, 'sin'), c = isSquareOf(tj.node, 'cos');
          if (s && c && show(s) === show(c)) {
            terms = terms.filter((_, k) => k !== i && k !== j);
            terms.push({ sign: 1, node: { t: 'num', v: 1, src: '1' } });
            changed = true;
          }
        }
        // 1 - sin²u = cos²u and 1 - cos²u = sin²u
        if (ti.sign === 1 && isNum(ti.node, 1) && tj.sign === -1) {
          const s = isSquareOf(tj.node, 'sin'), c = isSquareOf(tj.node, 'cos');
          if (s) { terms = terms.filter((_, k) => k !== i && k !== j); terms.push({ sign: 1, node: { t: 'bin', op: '^', a: { t: 'call', name: 'cos', args: [s] }, b: { t: 'num', v: 2, src: '2' } } }); changed = true; }
          else if (c) { terms = terms.filter((_, k) => k !== i && k !== j); terms.push({ sign: 1, node: { t: 'bin', op: '^', a: { t: 'call', name: 'sin', args: [c] }, b: { t: 'num', v: 2, src: '2' } } }); changed = true; }
        }
      }
    }
  }
  void usedSin; void usedCos;
  if (!terms.length) return { t: 'num', v: 0, src: '0' };
  let out = terms[0].sign === 1 ? terms[0].node : { t: 'neg', e: terms[0].node };
  for (let k = 1; k < terms.length; k++) {
    const t = terms[k];
    out = t.sign === 1 ? { t: 'bin', op: '+', a: out, b: t.node } : { t: 'bin', op: '-', a: out, b: t.node };
  }
  return out;
}

// The formula with identities applied, as text. Returns null if the formula cannot be read.
function identitiesText(text) {
  let tree;
  try { tree = E.parse(text).tree; } catch (error) { return null; }
  try {
    return show(rewrite(tree));
  } catch (error) {
    return null;
  }
}

module.exports = { identitiesText, show, rewrite, termsOf, sumOf };
