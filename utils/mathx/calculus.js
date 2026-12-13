'use strict';
// Antiderivatives (with + C) from a table, and solving an equation for one letter when the others stay as letters.
const E = require('./engine');
const { Q, fromAST, ratFromAST, variablesIn, showPoly, simplify, Poly, NotPoly } = require('./poly');
const { termsOf, show } = require('./identities');

const showQ = q => (q.d === 1n ? q.n.toString() : `(${q.n}/${q.d})`);
const qmul = (a, b) => new Q(a.n * b.n, a.d * b.d);

// ∫ c·x^k: the polynomial version, exact. Returns text or throws NotPoly.
function polyAntiderivative(node, v) {
  const p = fromAST(node, [v]);
  const out = new Poly(1);
  for (const [k, c] of p.t) {
    const e = Number(k);
    out.t.set(String(e + 1), new Q(c.n, c.d * BigInt(e + 1)));
  }
  return showPoly(out, [v]);
}

// A linear function a·v + b, as [a, b] (fractions as Q), or null.
function linearParts(node, v) {
  try {
    const p = fromAST(node, [v]);
    if (p.totalDegree() > 1) return null;
    return [p.t.get('1') || new Q(0n), p.t.get('0') || new Q(0n)];
  } catch (error) {
    return null;
  }
}

// ∫ p(x)·sin(ax), ∫ p(x)·cos(ax) and ∫ p(x)·e^(ax), exact, for any polynomial p. Uses e^(iax) and takes real or imaginary parts.
function polyTrigOrExp(node, v) {
  if (node.t !== 'bin' || node.op !== '*') return null;
  let fnNode = null, polyNode = null;
  for (const [f, p] of [[node.a, node.b], [node.b, node.a]]) {
    if (f.t === 'call' && ['sin', 'cos', 'exp'].includes(f.name) && f.args.length === 1) { fnNode = f; polyNode = p; break; }
  }
  if (!fnNode) return null;
  const lin = linearParts(fnNode.args[0], v);
  if (!lin || lin[1].n !== 0n || lin[0].n === 0n) return null;
  let P;
  try { P = fromAST(polyNode, [v]); } catch (error) { return null; }
  const a = lin[0];
  const inner = show(fnNode.args[0]);
  const Re = new Poly(1), Im = new Poly(1);
  const addTo = (poly, pw, q) => {
    const k = String(pw);
    const cur = poly.t.get(k);
    const s = cur ? new Q(cur.n * q.d + q.n * cur.d, cur.d * q.d) : q;
    if (s.n === 0n) poly.t.delete(k); else poly.t.set(k, s);
  };
  const qPow = (q, e) => new Q(q.n ** BigInt(e), q.d ** BigInt(e));
  for (const [k, cf] of P.t) {
    const n = Number(k);
    for (let j = 0; j <= n; j++) {
      let falling = 1n;
      for (let t = 0; t < j; t++) falling *= BigInt(n - t);
      const sign = j % 2 ? -1n : 1n;
      const coef = new Q(cf.n * falling * sign, cf.d * 1n);
      const scaled = new Q(coef.n, coef.d * qPow(a, j + 1).n === 0n ? 1n : 1n);
      const q = (() => { const ap = qPow(a, j + 1); return new Q(scaled.n * ap.d, scaled.d * ap.n); })();
      const pw = n - j;
      if (fnNode.name === 'exp') { addTo(Re, pw, q); continue; }
      const m = (j + 1) % 4;
      if (m === 0) addTo(Re, pw, q);
      else if (m === 1) addTo(Im, pw, new Q(-q.n, q.d));
      else if (m === 2) addTo(Re, pw, new Q(-q.n, q.d));
      else addTo(Im, pw, q);
    }
  }
  const wrapP = poly => {
    if (!poly.t.size) return null;
    const t = showPoly(poly, [v]);
    return poly.t.size > 1 ? `(${t})` : t;
  };
  // A term such as "1·sin(x)" or "-x·cos(x)": the coefficient is written only when it is not 1.
  const term = (poly, fn) => {
    if (!poly.t.size) return null;
    const body = showPoly(poly, [v]);
    if (body === '1') return fn;
    if (body === '-1') return `-${fn}`;
    return `${poly.t.size > 1 ? `(${body})` : body}*${fn}`;
  };
  const joinTerms = parts => parts.filter(Boolean).map((t, k) => (k === 0 ? t : t.startsWith('-') ? ` - ${t.slice(1)}` : ` + ${t}`)).join('') || '0';
  if (fnNode.name === 'exp') return joinTerms([term(Re, `exp(${inner})`)]);
  if (fnNode.name === 'sin') return joinTerms([term(Re, `sin(${inner})`), term(Im, `cos(${inner})`)]);
  return joinTerms([term(Re, `cos(${inner})`), term(Im.neg(), `sin(${inner})`)]);
}

// The antiderivative of one term (without the + C), as text. Throws if the table does not cover it.
// ∫ x^n·ln|x| dx = x^(n+1)/(n+1)·ln|x| - x^(n+1)/(n+1)², extended to any polynomial times ln|x|.
function polyLn(node, v) {
  let polyNode = null;
  if (node.t === 'call' && node.name === 'ln' && node.args.length === 1 && node.args[0].t === 'var' && node.args[0].name === v) polyNode = { t: 'num', v: 1, src: '1' };
  else if (node.t === 'bin' && node.op === '*') {
    if (node.a.t === 'call' && node.a.name === 'ln' && node.a.args[0].t === 'var' && node.a.args[0].name === v) polyNode = node.b;
    else if (node.b.t === 'call' && node.b.name === 'ln' && node.b.args[0].t === 'var' && node.b.args[0].name === v) polyNode = node.a;
  }
  if (!polyNode) return null;
  let P;
  try { P = fromAST(polyNode, [v]); } catch (error) { return null; }
  const L = new Poly(1), R = new Poly(1);
  for (const [k, cf] of P.t) {
    const n = Number(k);
    const m = n + 1;
    L.t.set(String(m), new Q(cf.n, cf.d * BigInt(m)));
    R.t.set(String(m), new Q(-cf.n, cf.d * BigInt(m) * BigInt(m)));
  }
  const term = (poly, fn) => {
    if (!poly.t.size) return null;
    const body = showPoly(poly, [v]);
    if (body === '1') return fn;
    if (body === '-1') return `-${fn}`;
    return `${poly.t.size > 1 ? `(${body})` : body}*${fn}`;
  };
  const parts = [term(L, `ln|${v}|`), R.t.size ? showPoly(R, [v]) : null].filter(Boolean);
  return parts.map((t, k) => (k === 0 ? t : t.startsWith('-') ? ` - ${t.slice(1)}` : ` + ${t}`)).join('') || '0';
}

function piece(node, v) {
  const logPart = polyLn(node, v);
  if (logPart) return logPart;
  const general = polyTrigOrExp(node, v);
  if (general) return general;
  try {
    return polyAntiderivative(node, v);
  } catch (error) {
    if (!(error instanceof NotPoly)) throw error;
  }
  const x = { t: 'var', name: v };
  const hasV = n => variablesIn(n).includes(v);
  if (node.t === 'group') return piece(node.e, v);
  if (node.t === 'neg') return `-(${piece(node.e, v)})`;
  if (node.t === 'bin' && node.op === '*') {
    if (!hasV(node.a)) return `${show(node.a)}*(${piece(node.b, v)})`;
    if (!hasV(node.b)) return `${show(node.b)}*(${piece(node.a, v)})`;
  }
  if (node.t === 'bin' && node.op === '/' && !hasV(node.b)) return `(${piece(node.a, v)})/${show(node.b)}`;
  if (node.t === 'bin' && node.op === '/' && node.a.t === 'num' && node.a.v === 1) {
    const lin = linearParts(node.b, v);
    if (lin && lin[1].n === 0n && lin[0].n !== 0n) {
      const a = lin[0];
      return a.n === 1n && a.d === 1n ? `ln|${v}|` : `(1/${showQ(a)}) ln|${show(node.b)}|`;
    }
  }
  if (node.t === 'call' && node.args.length === 1) {
    const lin = linearParts(node.args[0], v);
    if (lin && lin[0].n !== 0n) {
      const a = lin[0], inner = show(node.args[0]);
      const scale = a.n === 1n && a.d === 1n ? '' : `(1/${showQ(a)})*`;
      if (node.name === 'exp') return `${scale}exp(${inner})`;
      if (node.name === 'sin') return `-${scale}cos(${inner})`;
      if (node.name === 'cos') return `${scale}sin(${inner})`;
    }
    if (node.name === 'ln' && node.args[0].t === 'var' && node.args[0].name === v) return `${v}*ln|${v}| - ${v}`;
  }
  // Integration by parts for x times sin, cos or exp of a·x.
  if (node.t === 'bin' && node.op === '*') {
    const [xSide, fnSide] = node.a.t === 'var' && node.a.name === v ? [node.a, node.b] : node.b.t === 'var' && node.b.name === v ? [node.b, node.a] : [null, null];
    if (xSide && fnSide.t === 'call' && fnSide.args.length === 1 && ['sin', 'cos', 'exp'].includes(fnSide.name)) {
      const lin = linearParts(fnSide.args[0], v);
      if (lin && lin[1].n === 0n && lin[0].n !== 0n) {
        const a = lin[0];
        const inner = show(fnSide.args[0]);
        const over = t => (a.n === 1n && a.d === 1n ? t : `(${t})/${showQ(a)}`);
        const over2 = t => (qmul(a, a).n === 1n && qmul(a, a).d === 1n ? t : `(${t})/${showQ(qmul(a, a))}`);
        if (fnSide.name === 'sin') return `${over(`-${v}*cos(${inner})`)} + ${over2(`sin(${inner})`)}`;
        if (fnSide.name === 'cos') return `${over(`${v}*sin(${inner})`)} + ${over2(`cos(${inner})`)}`;
        return `exp(${inner})*(${over(v)} - ${over2('1')})`;
      }
    }
  }
  throw new Error(`the antiderivative of this part is not in my table yet: ${show(node)}`);
}

// The antiderivative of a formula in one letter. Returns { ok, text } or { ok: false, error }.
function antiderivative(text) {
  let tree;
  try { tree = E.parse(text).tree; } catch (error) { return { ok: false, error: error.message }; }
  const vars = variablesIn(tree);
  if (vars.length > 1) return { ok: false, error: 'the antiderivative is for one letter at a time' };
  const v = vars[0] || 'x';
  try {
    return { ok: true, text: `${polyAntiderivativeOrPieces(tree, v)} + C` };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
function polyAntiderivativeOrPieces(tree, v) {
  try {
    return polyAntiderivative(tree, v);
  } catch (error) {
    if (!(error instanceof NotPoly)) throw error;
  }
  const parts = termsOf(tree).map(({ sign, node }) => {
    const p = piece(node, v);
    return { sign, text: p };
  });
  return parts.map((p, i) => {
    const body = /[\s+]/.test(p.text) ? `(${p.text})` : p.text;
    if (i === 0) return p.sign === 1 ? p.text : `-${body}`;
    return p.sign === 1 ? ` + ${p.text}` : ` - ${body}`;
  }).join('');
}

// Solves "lhs = rhs" for one letter, leaving the other letters in the answer. The unknown must appear in a straight line.
// Returns { ok, text } or { ok: false, error }.
function solveForLetter(equation, unknown) {
  const parts = String(equation).split('=').map(s => s.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, error: 'an equation needs exactly one =' };
  let tree;
  try { tree = E.parse(`(${parts[0]})-(${parts[1]})`).tree; } catch (error) { return { ok: false, error: error.message }; }
  const others = variablesIn(tree).filter(n => n !== unknown);
  const vars = [unknown, ...others];
  let p;
  try { p = ratFromAST(tree, vars)[0]; } catch (error) { return { ok: false, error: error.message }; }
  // Split by the power of the unknown: A·x + B = 0.
  const A = new Poly(others.length), B = new Poly(others.length);
  for (const [k, c] of p.t) {
    const e = k.split(',').map(Number);
    if (e[0] > 1) return { ok: false, error: `${unknown} appears in a power, so it is not a straight line` };
    const rest = e.slice(1).join(',') || (others.length ? '0'.repeat(0) : '');
    const key = others.length ? e.slice(1).join(',') : '';
    (e[0] === 1 ? A : B).t.set(key, c);
  }
  if (!A.t.size) return { ok: false, error: `${unknown} cancels out, so the equation does not solve for it` };
  if (others.length === 0) return { ok: true, text: `${unknown} = ${showPoly(B.scale(new Q(-1n)), [])}/${showPoly(A, [])}` };
  const numText = showPoly(B.neg(), others), denText = showPoly(A, others);
  const combined = simplify(`(${numText})/(${denText})`);
  const body = combined.ok ? combined.text.replace(/ \(common factors.*\)$/, '') : `(${numText})/(${denText})`;
  return { ok: true, text: `${unknown} = ${body}` };
}

module.exports = { antiderivative, solveForLetter };
