'use strict';
// mathx engine: complex numbers, a parser for the symbol list, and numerical calculus.
// Results are numerical (about 8-10 digits) with an error estimate where one applies.
// Symbolic constructs (quantifiers, arrows, geometry symbols, proportionality, set operations) are shown as written.

class MathError extends Error {}
const fail = msg => { throw new MathError(msg); };

// ---------- complex numbers ----------
class C { constructor(re = 0, im = 0) { this.re = re; this.im = im; } }
const R = x => new C(x, 0);
const ZERO = new C(0, 0);
const ONE = new C(1, 0);
const IMAG = new C(0, 1);
const add = (a, b) => new C(a.re + b.re, a.im + b.im);
const sub = (a, b) => new C(a.re - b.re, a.im - b.im);
const mul = (a, b) => new C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  if (d === 0) fail('division by zero');
  return new C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const absC = a => Math.hypot(a.re, a.im);
const argC = a => Math.atan2(a.im, a.re);
const isZero = a => a.re === 0 && a.im === 0;
const expC = a => { const m = Math.exp(a.re); return new C(m * Math.cos(a.im), m * Math.sin(a.im)); };
const logC = a => { if (isZero(a)) fail('log of 0'); return new C(Math.log(absC(a)), argC(a)); };
const powC = (a, b) => {
  if (isZero(a)) {
    if (isZero(b)) return ONE;
    if (b.re > 0) return ZERO;
    fail('0 raised to a non-positive power');
  }
  if (b.im === 0 && Number.isInteger(b.re) && Math.abs(b.re) <= 1000) {
    let n = Math.abs(b.re), r = ONE, base = a;
    while (n > 0) { if (n & 1) r = mul(r, base); base = mul(base, base); n >>= 1; }
    return b.re < 0 ? div(ONE, r) : r;
  }
  return expC(mul(b, logC(a)));
};
const sqrtC = a => powC(a, R(0.5));

// Trigonometric and hyperbolic functions, for complex arguments.
const sinC = z => { const iz = mul(IMAG, z); return div(sub(expC(iz), expC(mul(R(-1), iz))), mul(R(2), IMAG)); };
const cosC = z => { const iz = mul(IMAG, z); return div(add(expC(iz), expC(mul(R(-1), iz))), R(2)); };
const tanC = z => div(sinC(z), cosC(z));
const sinhC = z => div(sub(expC(z), expC(mul(R(-1), z))), R(2));
const coshC = z => div(add(expC(z), expC(mul(R(-1), z))), R(2));
const tanhC = z => div(sinhC(z), coshC(z));
const arcsinC = z => mul(R(-1), mul(IMAG, logC(add(mul(IMAG, z), sqrtC(sub(ONE, mul(z, z)))))));
const arccosC = z => sub(R(Math.PI / 2), arcsinC(z));
const arctanC = z => mul(mul(IMAG, R(0.5)), sub(logC(sub(ONE, mul(IMAG, z))), logC(add(ONE, mul(IMAG, z)))));

// Gamma. For Re(z) < 1/2 the reflection formula is used. Otherwise z is shifted up to Re(z) >= 15 with
// Gamma(z) = Gamma(z+1)/z, and Stirling's series (with 6 terms) gives the value to about 1e-14.
function gammaC(z) {
  if (z.re < 0.5) return div(R(Math.PI), mul(sinC(mul(R(Math.PI), z)), gammaC(sub(ONE, z))));
  let shift = ONE;
  let w = z;
  while (w.re < 15) { shift = mul(shift, w); w = add(w, ONE); }
  const w2 = mul(w, w);
  const series = add(
    add(add(div(R(1), mul(R(12), w)), div(R(-1), mul(R(360), mul(w2, w)))), div(R(1), mul(R(1260), mul(mul(w2, w2), w)))),
    add(div(R(-1), mul(R(1680), mul(mul(mul(w2, w2), w2), w))), div(R(1), mul(R(1188), mul(mul(mul(w2, w2), w2), mul(w2, w)))))
  );
  const logGamma = add(sub(mul(sub(w, R(0.5)), logC(w)), w), add(R(0.5 * Math.log(2 * Math.PI)), series));
  return div(expC(logGamma), shift);
}

// Riemann zeta, by Borwein's algorithm (works for every complex s except 1).
function zetaC(s) {
  const dev = sub(s, ONE);
  if (absC(dev) < 1e-15) fail('zeta has a pole at 1');
  // Very close to the pole, use the Laurent expansion 1/(s-1) + gamma, which the series below cannot resolve.
  if (absC(dev) < 1e-6) return add(div(ONE, dev), R(0.5772156649015329));
  const n = 40;
  const fact = m => { let r = 1; for (let j = 2; j <= m; j++) r *= j; return r; };
  const terms = [];
  for (let i = 0; i <= n; i++) terms.push(fact(n + i - 1) * Math.pow(4, i) / (fact(n - i) * fact(2 * i)));
  const d = [];
  let acc = 0;
  for (let k = 0; k <= n; k++) { acc += terms[k]; d.push(n * acc); }
  const dn = d[n];
  let sum = ZERO;
  for (let k = 0; k < n; k++) {
    const coef = (k % 2 ? -1 : 1) * (d[k] - dn);
    sum = add(sum, div(R(coef), powC(R(k + 1), s)));
  }
  const factor = sub(ONE, powC(R(2), sub(ONE, s)));
  return div(mul(R(-1), sum), mul(R(dn), factor));
}

// Error function, for real x, by its power series.
function erfReal(x) {
  if (Math.abs(x) > 6) return Math.sign(x);
  let sum = 0, term = x;
  for (let n = 0; n < 300; n++) {
    sum += term / (2 * n + 1);
    term *= -x * x / (n + 1);
    if (Math.abs(term) < 1e-18) break;
  }
  return 2 / Math.sqrt(Math.PI) * sum;
}

// ---------- values ----------
// A value is a C (number), a Vec (array of C), a Mat (array of rows of C), a boolean, a Sym (shown as written), or a Set.
class Vec { constructor(items) { this.items = items; } }
class Mat { constructor(rows) { this.rows = rows; } }
class Sym { constructor(text) { this.text = text; } }
class SetVal { constructor(name) { this.name = name; } } // R, C, Z, N, Q, or 'empty'

const toC = v => {
  if (v instanceof C) return v;
  if (typeof v === 'number') return R(v);
  fail('expected a number');
};

// ---------- tokens ----------
const GREEK = 'α-ωΑ-Ω';
const LETTER = new RegExp(`[A-Za-z${GREEK}]`);
const LETTERS = new RegExp(`^[A-Za-z${GREEK}]+$`);
const SETS = { 'ℕ': 'N', 'ℤ': 'Z', 'ℚ': 'Q', 'ℝ': 'R', 'ℂ': 'C' };
const SYMBOLS = new Set(['∠', '⊥', '∥', '△', '□', '○']);
// Words that are read as a whole (functions, keywords, named constants), not split into letters.
const KNOWN_WORDS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'coth', 'sech', 'csch', 'log', 'ln', 'exp', 'abs', 'floor', 'ceil', 'round', 'sqrt', 'cbrt', 'fourthroot', 'erf',
  'gamma', 'zeta', 'Γ', 'ζ', 'det', 'gcd', 'lcm', 'mod', 'min', 'max', 'angle', 'dot', 'lim', 'pi', 'tau', 'phi', 'at', 'to']);
const SYM_OPS = new Set(['→', '↔', '↦', '⇒', '⇔', '∀', '∃', '∝', '⊂', '⊆', '∪', '∩', '∅']);

function tokenize(src) {
  const out = [];
  let i = 0;
  const push = (type, v, s, e) => out.push({ type, v, s, e });
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const s = i;
    // numbers, with an optional exponent such as 1e-3
    if (/[0-9.]/.test(c)) {
      let n = '';
      while (i < src.length && /[0-9.]/.test(src[i])) n += src[i++];
      if ((src[i] === 'e' || src[i] === 'E') && /[+-]?[0-9]/.test(src.slice(i + 1, i + 3))) {
        n += src[i++];
        if (src[i] === '+' || src[i] === '-') n += src[i++];
        while (i < src.length && /[0-9]/.test(src[i])) n += src[i++];
      }
      const v = parseFloat(n);
      if (!Number.isFinite(v)) fail(`bad number ${n}`);
      push('num', v, s, i);
      continue;
    }
    if ('πτγφ'.includes(c)) { push('id', { 'π': 'pi', 'τ': 'tau', 'γ': 'gamma', 'φ': 'phi' }[c], s, i + 1); i++; continue; }
    if (LETTER.test(c)) {
      let w = '';
      while (i < src.length && LETTER.test(src[i]) && !'πτγφ'.includes(src[i])) w += src[i++];
      if (w === 'at' || w === 'to') push('kw', w, s, i);
      else if (/^d[A-Za-zα-ωΑ-Ω]$/.test(w)) push('diff', w.slice(1), s, i);
      else if (w.length === 1 || KNOWN_WORDS.has(w)) push('id', w, s, i);
      else {
        // a run of letters such as iθ or xy is read as letters multiplied together
        const letters = [...w];
        letters.forEach((ch, k) => {
          if (k > 0) push('op', '*', s, s);
          push('id', ch, s, i);
        });
      }
      continue;
    }
    i++;
    const two = src.slice(i - 1, i + 1);
    if (two === '<<' || two === '>>') { push('op', two, s, i + 1); i++; continue; }
    if (two === '<=') { push('op', '≤', s, i + 1); i++; continue; }
    if (two === '>=') { push('op', '≥', s, i + 1); i++; continue; }
    if (SETS[c]) { push('set', SETS[c], s, i); continue; }
    if (c === '²') { push('op', '^', s, i); push('num', 2, s, i); continue; }
    if (c === '³') { push('op', '^', s, i); push('num', 3, s, i); continue; }
    if (c === 'π') { push('id', 'pi', s, i); continue; }
    if (c === 'τ') { push('id', 'tau', s, i); continue; }
    if (c === 'γ') { push('id', 'gamma', s, i); continue; }
    if (c === 'φ') { push('id', 'phi', s, i); continue; }
    if (c === '∞') { push('num', Infinity, s, i); continue; }
    if (c === '−') { push('op', '-', s, i); continue; }
    if (c === '×' || c === '·') { push('op', c, s, i); continue; }
    if (c === '÷') { push('op', '/', s, i); continue; }
    if (c === '≠' || c === '≈' || c === '≡' || c === '≤' || c === '≥' || c === '∈' || c === '∝' || c === '∧' || c === '∨' ||
        c === '¬' || c === '±' || c === '∓' || c === '°' || c === '!' || c === '√' || c === '∛' || c === '∜' ||
        c === '∑' || c === '∏' || c === '∫' || c === '∂' || c === '∇' || c === '∀' || c === '∃' || c === '→' ||
        c === '↔' || c === '↦' || c === '⇒' || c === '⇔' || c === '⊂' || c === '⊆' || c === '∪' || c === '∩' || c === '∅' ||
        c === '⟨' || c === '⟩' || SYMBOLS.has(c)) {
      if (c === '⟨') push('op', '<<', s, i);
      else if (c === '⟩') push('op', '>>', s, i);
      else if (SYMBOLS.has(c)) push(c === '⊥' || c === '∥' ? 'op' : 'sym', c, s, i);
      else push('op', c, s, i);
      continue;
    }
    if ('+-*/^()[]{},=<>|'.includes(c)) { push('op', c, s, i); continue; }
    fail(`unknown symbol "${c}"`);
  }
  push('end', null, src.length, src.length);
  return out;
}

// ---------- parser (precedence climbing) ----------
const BIN = {
  '⇔': [1, 1], '→': [1, 1], '↔': [1, 1], '↦': [1, 1], '⇒': [2, 2], '∨': [3, 3], '∧': [4, 4],
  '=': [5, 5], '≠': [5, 5], '≈': [5, 5], '≡': [5, 5], '<': [5, 5], '>': [5, 5], '≤': [5, 5], '≥': [5, 5],
  '∝': [5, 5], '∈': [5, 5], '⊂': [5, 5], '⊆': [5, 5], '∪': [5, 5], '∩': [5, 5], '⊥': [5, 5], '∥': [5, 5],
  '+': [6, 7], '-': [6, 7], '±': [6, 7], '∓': [6, 7],
  '*': [7, 8], '/': [7, 8], '×': [7, 8], '·': [7, 8],
  '^': [10, 9]
};
const POST = { '!': 11, '°': 11 };
// Geometry symbols that take points in brackets, such as △((0,0),(4,0),(0,3)).
const GEOM = { '∠': 'angleAt', '△': 'triangle', '□': 'quad', '○': 'circle' };
const FUNCTION_NAMES = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'coth', 'sech', 'csch', 'log', 'ln', 'exp', 'abs', 'floor', 'ceil', 'round', 'sqrt', 'cbrt', 'fourthroot', 'erf',
  'gamma', 'zeta', 'Γ', 'ζ']);
// A token that can start the argument of a function written without brackets.
const argStart = t => t.type === 'num' || t.type === 'id' || t.type === 'set' ||
  (t.type === 'op' && ['(', '|', '√', '∛', '∜', '['].includes(t.v));

function parse(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const isOp = (t, v) => t.type === 'op' && t.v === v;
  const expect = (v) => {
    const t = next();
    if (!isOp(t, v)) fail(`expected "${v}"`);
    return t;
  };

  // A token that can begin a value, used for implicit multiplication such as 2x or 2(x+1).
  const startsValue = t => t.type === 'num' || t.type === 'id' || t.type === 'set' ||
    (t.type === 'op' && ['(', '[', '√', '∛', '∜', '¬', '∑', '∏', '∫', '∂', '∇', '<<', '-', '+'].includes(t.v)) ||
    (t.type === 'op' && ['∀', '∃', '∑', '∏'].includes(t.v)) || (t.type === 'sym') || (t.type === 'op' && SYM_OPS.has(t.v));

  function parseList(close) {
    const items = [];
    if (isOp(peek(), close)) { next(); return items; }
    for (;;) {
      items.push(parseExpr(0));
      if (isOp(peek(), ',')) { next(); continue; }
      expect(close);
      return items;
    }
  }

  function parseCallArgs() {
    expect('(');
    return parseList(')');
  }

  function parsePrefix() {
    const t = next();
    const start = t.s;
    let node;
    switch (t.type) {
      case 'num': node = { t: 'num', v: t.v }; break;
      case 'set': node = { t: 'set', v: t.v }; break;
      case 'sym': {
        if (isOp(peek(), '(') && GEOM[t.v]) node = { t: 'call', name: GEOM[t.v], args: parseCallArgs() };
        else node = { t: 'sym', src: null, operand: parseExpr(12) };
        break;
      }
      case 'diff': fail(`"d${t.v}" must come at the end of an integral`); break;
      case 'kw': fail(`unexpected "${t.v}"`); break;
      case 'id': {
        if (t.v === 'at') fail('unexpected "at"');
        // An image: x∈{1, 2, 3} ↦ expression. If there is no ↦ after the set, it is read as an ordinary "x ∈ S" instead.
        if (isOp(peek(), '∈')) {
          const save = p;
          try {
            next();
            const set = parseExpr(9);
            if (isOp(peek(), '↦')) { next(); return { t: 'image', name: t.v, set, body: parseExpr(5) }; }
          } catch (error) {
            // not an image: read it as an ordinary expression below
          }
          p = save;
        }
        if (t.v === 'lim' && isOp(peek(), '[')) {
          next();
          const v = next();
          if (v.type !== 'id') fail('expected a variable in lim[ ]');
          expect('→');
          const target = parseExpr(6);
          expect(']');
          return { t: 'lim', name: v.v, target, body: parseExpr(5) };
        }
        if (isOp(peek(), '(')) node = { t: 'call', name: t.v, args: parseCallArgs() };
        else if (FUNCTION_NAMES.has(t.v) && argStart(peek())) node = { t: 'call', name: t.v, args: [parseExpr(9)] };
        else node = { t: 'var', name: t.v };
        break;
      }
      case 'op': node = parseOpPrefix(t); break;
      default: fail('unexpected end of input');
    }
    node.src = src.slice(start, toks[p - 1].e);
    return node;
  }

  function parseOpPrefix(t) {
    switch (t.v) {
      case '(': {
        const first = parseExpr(0);
        if (isOp(peek(), ',')) {
          next();
          const rest = parseList(')');
          return { t: 'vec', items: [first, ...rest] };
        }
        expect(')');
        return { t: 'group', e: first };
      }
      case '[': {
        const items = parseList(']');
        if (items.length && items.every(i => i.t === 'vec')) return { t: 'mat', rows: items.map(i => i.items) };
        return { t: 'vec', items };
      }
      case '{': {
        // Set-builder notation: {x | predicate}
        if (peek().type === 'id' && toks[p + 1] && isOp(toks[p + 1], '|')) {
          const name = next().v;
          next();
          const pred = parseExpr(0);
          expect('}');
          return { t: 'setbuilder', name, pred };
        }
        const items = parseList('}');
        return { t: 'setlit', items };
      }
      case '|': {
        const e = parseExpr(0);
        expect('|');
        return { t: 'call', name: 'abs', args: [e] };
      }
      case '-': return { t: 'neg', e: parseExpr(8) };
      case '+': return parseExpr(8);
      case '√': return { t: 'call', name: 'sqrt', args: [parseExpr(9)] };
      case '∛': return { t: 'call', name: 'cbrt', args: [parseExpr(9)] };
      case '∜': return { t: 'call', name: 'fourthroot', args: [parseExpr(9)] };
      case '¬': return { t: 'not', e: parseExpr(4) };
      case '±': return { t: 'pm', e: parseExpr(8) };
      case '∓': return { t: 'mp', e: parseExpr(8) };
      case '<<': {
        const items = [];
        if (isOp(peek(), '>>')) fail('empty inner product');
        for (;;) {
          items.push(parseExpr(0));
          if (isOp(peek(), ',')) { next(); continue; }
          expect('>>');
          break;
        }
        return { t: 'inner', items };
      }
      case '∀': case '∃': {
        const v = next();
        if (v.type !== 'id') fail(`expected a variable after ${t.v}`);
        if (!isOp(next(), '∈')) fail(`expected "∈" after the variable, for example ${t.v}x∈{1, 2, 3}`);
        const set = parseExpr(9);
        return { t: t.v === '∀' ? 'forall' : 'exists', name: v.v, set, body: parseExpr(5) };
      }
      case '∑': case '∏': return parseSeries(t.v === '∑' ? 'sum' : 'prod');
      case '∫': return parseIntegral();
      case '∂': {
        expect('[');
        const v = next();
        if (v.type !== 'id') fail('expected a variable inside ∂[ ]');
        expect(']');
        const body = parseExpr(9);
        let at = null;
        if (peek().type === 'kw' && peek().v === 'at') { next(); at = parseAt(); }
        return { t: 'deriv', name: v.v, body, at };
      }
      case '∇': return parseNabla();
      case '∅': return { t: 'setlit', items: [] };
      default:
        if (SYM_OPS.has(t.v)) return { t: 'sym', operand: parseExpr(5) };
        fail(`unexpected "${t.v}"`);
    }
  }

  function parseAt() {
    // "at x=2" for a derivative, or "at (1,2,3)" for nabla: either a point or a single assignment
    if (peek().type === 'id' && toks[p + 1] && isOp(toks[p + 1], '=')) {
      const name = next().v;
      next();
      return { t: 'assign', name, e: parseExpr(6) };
    }
    return parseExpr(6);
  }

  function parseSeries(kind) {
    expect('[');
    const v = next();
    if (v.type !== 'id') fail(`expected a variable in ${kind === 'sum' ? '∑' : '∏'}[ ]`);
    expect('=');
    const lo = parseExpr(6);
    const to = next();
    if (!(to.type === 'kw' && to.v === 'to')) fail('expected "to"');
    const hi = parseExpr(6);
    expect(']');
    const body = parseExpr(5);
    return { t: kind, name: v.v, lo, hi, body };
  }

  function parseIntegral() {
    expect('[');
    const lo = parseExpr(6);
    const to = next();
    if (!(to.type === 'kw' && to.v === 'to')) fail('expected "to"');
    const hi = parseExpr(6);
    expect(']');
    const body = parseExpr(5);
    const d = peek();
    if (d.type !== 'diff') fail('an integral needs its variable, for example dx or dθ, at the end');
    next();
    return { t: 'integral', name: d.v, lo, hi, body };
  }

  function parseNabla() {
    let op = 'grad';
    if (isOp(peek(), '·')) { next(); op = 'div'; }
    else if (isOp(peek(), '×')) { next(); op = 'curl'; }
    else if (isOp(peek(), '^') && toks[p + 1] && toks[p + 1].type === 'num' && toks[p + 1].v === 2) { next(); next(); op = 'lap'; }
    const arg = parseExpr(9);
    let at = null;
    if (peek().type === 'kw' && peek().v === 'at') { next(); at = parseAt(); }
    return { t: 'nabla', op, arg, at };
  }

  function parseExpr(minBp) {
    const startS = peek().s;
    let left = parsePrefix();
    for (;;) {
      const t = peek();
      if (t.type === 'end') break;
      if (t.type === 'kw') break;
      if (t.type === 'op' && POST[t.v] !== undefined) {
        if (POST[t.v] < minBp) break;
        next();
        left = { t: t.v === '!' ? 'fact' : 'deg', e: left, src: src.slice(startS, t.e) };
        continue;
      }
      if (t.type === 'op' && BIN[t.v]) {
        const [lbp, rbp] = BIN[t.v];
        if (lbp < minBp) break;
        next();
        const right = parseExpr(rbp);
        left = { t: 'bin', op: t.v, a: left, b: right, src: src.slice(startS, toks[p - 1].e) };
        continue;
      }
      if (t.type === 'op' && SYM_OPS.has(t.v) && !BIN[t.v]) {
        // arrows and symbolic relations
        if (1 < minBp) break;
        next();
        const right = parseExpr(2);
        left = { t: 'bin', op: t.v, a: left, b: right, src: src.slice(startS, toks[p - 1].e) };
        continue;
      }
      if (startsValue(t) && 7 >= minBp && !(t.type === 'op' && (t.v === '-' || t.v === '+'))) {
        // implicit multiplication: 2x, 2(x+1), 2π
        const right = parseExpr(8);
        left = { t: 'bin', op: '*', a: left, b: right, src: src.slice(startS, toks[p - 1].e) };
        continue;
      }
      break;
    }
    return left;
  }

  const tree = parseExpr(0);
  if (peek().type !== 'end') fail(`unexpected "${peek().v !== undefined ? peek().v : ''}"`);
  return { tree, src };
}

module.exports = { C, R, ONE, ZERO, IMAG, Vec, Mat, Sym, SetVal, MathError, fail, toC, add, sub, mul, div, absC, argC, isZero,
  expC, logC, powC, sqrtC, sinC, cosC, tanC, sinhC, coshC, tanhC, arcsinC, arccosC, arctanC, gammaC, zetaC, erfReal, parse, tokenize };
