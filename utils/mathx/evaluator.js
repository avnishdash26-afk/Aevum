'use strict';
// mathx evaluator: computes the parsed tree, with numerical calculus, nabla, determinants and set membership.
const E = require('./engine');
const { tryExact } = require('./exact');
const { C, R, ONE, ZERO, IMAG, Vec, Mat, Sym, SetVal, MathError, fail, toC, add, sub, mul, div, absC, argC, isZero } = E;

const CONSTANTS = {
  pi: () => R(Math.PI), e: () => R(Math.E), i: () => IMAG, tau: () => R(2 * Math.PI),
  gamma: () => R(0.5772156649015329), phi: () => R((1 + Math.sqrt(5)) / 2), inf: () => R(Infinity)
};
const REAL_FN = {
  sin: E.sinC, cos: E.cosC, tan: E.tanC, sinh: E.sinhC, cosh: E.coshC, tanh: E.tanhC,
  cot: z => div(ONE, E.tanC(z)), sec: z => div(ONE, E.cosC(z)), csc: z => div(ONE, E.sinC(z)),
  coth: z => div(ONE, E.tanhC(z)), sech: z => div(ONE, E.coshC(z)), csch: z => div(ONE, E.sinhC(z)),
  arcsin: E.arcsinC, arccos: E.arccosC, arctan: E.arctanC,
  log: z => div(E.logC(z), R(Math.LN10)), ln: E.logC, exp: E.expC, sqrt: E.sqrtC, cbrt: z => E.powC(z, R(1 / 3)), fourthroot: z => E.powC(z, R(0.25)),
  erf: z => { if (Math.abs(z.im) > 1e-14) fail('erf is only computed for real numbers'); return R(E.erfReal(z.re)); },
  gamma: E.gammaC, Γ: E.gammaC, zeta: E.zetaC, ζ: E.zetaC
};

const realOf = (v, name) => {
  const c = toC(v);
  if (Math.abs(c.im) > 1e-12) fail(`${name} needs a real number`);
  return c.re;
};
const isInt = x => Math.abs(x - Math.round(x)) < 1e-9;

// ---------- finite sets ----------
// A finite set of numbers, such as {1, 2, 3}. Sorted, with repeats removed.
const sameNum = (x, y) => absC(sub(x, y)) <= 1e-9 * Math.max(1, absC(x), absC(y));
const byNum = (x, y) => (x.re - y.re) || (x.im - y.im);
// A set described by a rule, such as {x | x > 2}. Membership is checked by evaluating the rule.
class SetPred {
  constructor(name, pred, env, src) { this.name = name; this.pred = pred; this.env = env; this.src = src; }
}

class FinSet {
  constructor(items) {
    const out = [];
    for (const x of items) if (!out.some(y => sameNum(x, y))) out.push(x);
    this.items = out.sort(byNum);
  }
}
const RANK = { empty: -1, N: 0, Z: 1, Q: 2, R: 3, C: 4 }; // ℕ ⊂ ℤ ⊂ ℚ ⊂ ℝ ⊂ ℂ
const hasNum = (set, x) => set.items.some(y => sameNum(x, y));
function equalSets(a, b) {
  if (a instanceof FinSet && b instanceof FinSet) return a.items.length === b.items.length && a.items.every(x => hasNum(b, x));
  if (a instanceof SetVal && b instanceof SetVal) return a.name === b.name;
  return false;
}
function subsetOf(a, b) {
  if (a instanceof FinSet) {
    if (b instanceof FinSet) return a.items.every(x => hasNum(b, x));
    return a.items.every(x => inSet(x, b.name));
  }
  if (b instanceof FinSet) return a.name === 'empty';
  return RANK[a.name] <= RANK[b.name];
}
// ∪, ∩, ⊂ and ⊆ between sets. Infinite sets such as ℕ are included where the result can be written out.
function setOp(op, a, b) {
  const okA = a instanceof FinSet || a instanceof SetVal, okB = b instanceof FinSet || b instanceof SetVal;
  if (!okA || !okB) fail(`${op} needs sets on both sides, such as {1, 2} or ℕ`);
  if (op === '⊆') return subsetOf(a, b);
  if (op === '⊂') return subsetOf(a, b) && !equalSets(a, b);
  const fa = a instanceof FinSet, fb = b instanceof FinSet;
  if (fa && fb) return new FinSet(op === '∪' ? [...a.items, ...b.items] : a.items.filter(x => hasNum(b, x)));
  if (!fa && !fb) return new SetVal(op === '∪' ? (RANK[a.name] >= RANK[b.name] ? a.name : b.name) : (RANK[a.name] <= RANK[b.name] ? a.name : b.name));
  const fin = fa ? a : b, named = fa ? b : a;
  if (op === '∩') return new FinSet(fin.items.filter(x => inSet(x, named.name)));
  return new Sym(`${fmt(a)} ∪ ${fmt(b)}`); // a finite set joined to an infinite one is an infinite set, shown as written
}

// ⊥ and ∥ for vectors: perpendicular means a zero dot product; parallel means a zero cross product.
function perpOrParallel(op, a, b) {
  const x = vecOf(a), y = vecOf(b);
  if (x.length !== y.length) fail('vectors must have the same length');
  const nx = Math.sqrt(x.reduce((s, c) => s + absC(c) ** 2, 0));
  const ny = Math.sqrt(y.reduce((s, c) => s + absC(c) ** 2, 0));
  if (nx === 0 || ny === 0) fail('a zero vector has no direction');
  const tol = 1e-9 * nx * ny;
  if (op === '⊥') return absC(dot(a, b)) <= tol;
  if (x.length === 2) return absC(sub(mul(x[0], y[1]), mul(x[1], y[0]))) <= tol;
  if (x.length === 3) {
    const cx = sub(mul(x[1], y[2]), mul(x[2], y[1]));
    const cy = sub(mul(x[2], y[0]), mul(x[0], y[2]));
    const cz = sub(mul(x[0], y[1]), mul(x[1], y[0]));
    return Math.hypot(absC(cx), absC(cy), absC(cz)) <= tol;
  }
  fail('∥ works for vectors with two or three coordinates');
  return false;
}

// ---------- vectors and matrices ----------
const vecOf = v => { if (!(v instanceof Vec)) fail('expected a vector like (1, 2, 3)'); return v.items; };
function dot(u, v) {
  const a = vecOf(u), b = vecOf(v);
  if (a.length !== b.length) fail('vectors must have the same length');
  return a.reduce((s, x, i) => add(s, mul(x, b[i])), ZERO);
}
function det(m) {
  if (!(m instanceof Mat)) fail('det needs a square matrix');
  const n = m.rows.length;
  if (m.rows.some(r => r.length !== n)) fail('det needs a square matrix');
  if (n > 4) fail('det works for matrices up to 4 by 4');
  const a = m.rows.map(r => r.map(x => ({ re: x.re, im: x.im })));
  let d = ONE;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (absC(a[r][c]) > absC(a[p][c])) p = r;
    if (absC(a[p][c]) < 1e-300) return ZERO;
    if (p !== c) { [a[p], a[c]] = [a[c], a[p]]; d = mul(d, R(-1)); }
    d = mul(d, a[c][c]);
    for (let r = c + 1; r < n; r++) {
      const f = div(a[r][c], a[c][c]);
      for (let k = c; k < n; k++) a[r][k] = sub(a[r][k], mul(f, a[c][k]));
    }
  }
  return d;
}
function angleBetween(u, v) {
  const a = vecOf(u), b = vecOf(v);
  const cos = dot(u, v).re / (Math.hypot(...a.map(absC)) * Math.hypot(...b.map(absC)));
  if (!Number.isFinite(cos)) fail('angle needs non-zero vectors');
  return R(Math.acos(Math.max(-1, Math.min(1, cos))));
}

// ---------- numerical calculus ----------
// Tanh-sinh quadrature over [a, b], for complex integrands. Returns the value and an error estimate.
function tanhSinh(f, a, b) {
  const sum = h => {
    let s = ZERO;
    const c = (a + b) / 2, half = (b - a) / 2, N = Math.round(3.5 / h);
    for (let k = -N; k <= N; k++) {
      const t = k * h;
      const u = Math.PI / 2 * Math.sinh(t);
      const x = c + half * Math.tanh(u);
      const w = half * Math.PI / 2 * Math.cosh(t) / (Math.cosh(u) * Math.cosh(u));
      // Nodes this close to an end add nothing measurable, and at the end itself the integrand can be undefined.
      const margin = 1e-14 * (b - a);
      if (!(x > a + margin && x < b - margin)) continue;
      s = add(s, mul(f(x), R(w * h)));
    }
    return s;
  };
  const fine = sum(1 / 64), coarse = sum(1 / 32);
  return { value: fine, error: absC(sub(fine, coarse)) };
}
function integrate(f, lo, hi) {
  if (lo === -Infinity && hi === Infinity) {
    const left = integrate(f, -Infinity, 0), right = integrate(f, 0, Infinity);
    return { value: add(left.value, right.value), error: left.error + right.error };
  }
  if (hi === Infinity) {
    return tanhSinh(t => mul(f(lo + t / (1 - t)), R(1 / ((1 - t) * (1 - t)))), 0, 1);
  }
  if (lo === -Infinity) {
    return tanhSinh(t => mul(f(hi - (1 - t) / t), R(1 / (t * t))), 0, 1);
  }
  if (!(lo < hi)) {
    if (lo === hi) return { value: ZERO, error: 0 };
    const r = integrate(f, hi, lo);
    return { value: mul(R(-1), r.value), error: r.error };
  }
  return adaptive(f, lo, hi, 0);
}

// Splits an interval in half wherever the error estimate is too large, so singularities inside the range are handled.
function adaptive(f, lo, hi, depth) {
  const r = tanhSinh(f, lo, hi);
  const tol = 1e-9 * Math.max(1, absC(r.value));
  if (r.error <= tol || depth >= 14) return r;
  const mid = (lo + hi) / 2;
  const left = adaptive(f, lo, mid, depth + 1);
  const right = adaptive(f, mid, hi, depth + 1);
  return { value: add(left.value, right.value), error: left.error + right.error };
}

// Partial derivative of the value of `fn(env)` with respect to `name`, at the env's value of `name`.
function partial(fn, env, name) {
  const x = realOf(env[name], name);
  const h = 1e-5 * Math.max(1, Math.abs(x));
  const up = fn({ ...env, [name]: R(x + h) }), down = fn({ ...env, [name]: R(x - h) });
  return div(sub(up, down), R(2 * h));
}
function secondPartial(fn, env, name) {
  const x = realOf(env[name], name);
  const h = 1e-4 * Math.max(1, Math.abs(x));
  const mid = fn(env), up = fn({ ...env, [name]: R(x + h) }), down = fn({ ...env, [name]: R(x - h) });
  return div(add(sub(up, mul(R(2), mid)), down), R(h * h));
}

// Limit as the variable approaches a value (or infinity), from both sides, and it must agree.
function limit(fn, env, name, target) {
  const sample = x => fn({ ...env, [name]: R(x) });
  if (target === Infinity || target === -Infinity) {
    const s = target === Infinity ? 1 : -1;
    const vals = [1e4, 1e6, 1e8].map(x => sample(s * x));
    const a = vals[1], b = vals[2];
    if (absC(sub(a, b)) > 1e-5 * Math.max(1, absC(b))) fail('the limit does not exist (or does not settle)');
    return b;
  }
  const hs = [1e-4, 1e-6, 1e-8].map(h => h * Math.max(1, Math.abs(target)));
  const right = hs.map(h => sample(target + h))[2], left = hs.map(h => sample(target - h))[2];
  if (absC(sub(right, left)) > 1e-5 * Math.max(1, absC(right))) fail('the limit does not exist: the two sides differ');
  return right;
}

// ---------- evaluation ----------
function evalNode(node, env) {
  switch (node.t) {
    case 'num': return R(node.v);
    case 'set': return new SetVal(node.v);
    case 'var': {
      if (node.name in env) return env[node.name];
      if (node.name in CONSTANTS) return CONSTANTS[node.name]();
      if (node.name === 'empty' || node.name === '∅') return new SetVal('empty');
      fail(`unknown name "${node.name}"`);
    }
    case 'group': return evalNode(node.e, env);
    case 'neg': return mul(R(-1), toC(evalNode(node.e, env)));
    case 'vec': return new Vec(node.items.map(i => toC(evalNode(i, env))));
    case 'mat': return new Mat(node.rows.map(r => r.map(i => toC(evalNode(i, env)))));
    case 'pm': case 'mp': { const c = toC(evalNode(node.e, env)); return new FinSet([c, mul(R(-1), c)]); }
    case 'not': { const v = evalNode(node.e, env); if (typeof v !== 'boolean') fail('¬ needs true or false'); return !v; }
    case 'fact': {
      const n = realOf(evalNode(node.e, env), 'factorial');
      if (!isInt(n) || n < 0 || n > 170) fail('factorial needs a whole number from 0 to 170');
      let r = 1; for (let k = 2; k <= Math.round(n); k++) r *= k;
      return R(r);
    }
    case 'deg': return mul(toC(evalNode(node.e, env)), R(Math.PI / 180));
    case 'sym': return new Sym(node.src || 'shown as written');
    case 'inner': {
      const vs = node.items.map(i => evalNode(i, env));
      if (vs.length !== 2) fail('the inner product takes two vectors');
      return dot(vs[0], vs[1]);
    }
    case 'call': return callFn(node, env);
    case 'bin': return evalBin(node, env);
    case 'sum': case 'prod': return series(node, env);
    case 'integral': {
      const lo = realOf(evalNode(node.lo, env), 'lower bound'), hi = realOf(evalNode(node.hi, env), 'upper bound');
      const r = integrate(x => toC(evalNode(node.body, { ...env, [node.name]: R(x) })), lo, hi);
      return { value: r.value, error: r.error };
    }
    case 'deriv': {
      const x = node.at ? evalNode(node.at.e, env) : null;
      if (!node.at) fail('a derivative needs a point, for example ∂[x](x^3) at x=2');
      const e2 = { ...env, [node.name]: x };
      return partial(v => toC(evalNode(node.body, v)), e2, node.name);
    }
    case 'setlit': return new FinSet(node.items.map(i => toC(evalNode(i, env))));
    case 'setbuilder': return new SetPred(node.name, node.pred, env, node.pred.src || '');
    case 'forall':
    case 'exists': {
      const S = evalNode(node.set, env);
      if (!(S instanceof FinSet)) fail('∀ and ∃ can only check a finite set, such as {1, 2, 3}');
      const results = S.items.map(x => {
        const r = evalNode(node.body, { ...env, [node.name]: x });
        if (typeof r !== 'boolean') fail(`${node.t === 'forall' ? '∀' : '∃'} needs a statement that is true or false`);
        return r;
      });
      return node.t === 'forall' ? results.every(Boolean) : results.some(Boolean);
    }
    case 'image': {
      const S = evalNode(node.set, env);
      if (!(S instanceof FinSet)) fail('↦ needs a finite set on the left, such as {1, 2, 3}');
      return new FinSet(S.items.map(x => toC(evalNode(node.body, { ...env, [node.name]: x }))));
    }
    case 'nabla': return evalNabla(node, env);
    case 'lim': {
      const target = realOf(evalNode(node.target, env), 'limit point');
      return limit(v => toC(evalNode(node.body, v)), env, node.name, target);
    }
    default: fail(`cannot evaluate ${node.t}`);
  }
}

function callFn(node, env) {
  const args = node.args.map(a => evalNode(a, env));
  if (node.name === 'abs') { const v = args[0]; if (v instanceof Vec) return R(Math.hypot(...v.items.map(absC))); return R(absC(toC(v))); }
  if (node.name === 'floor' || node.name === 'ceil' || node.name === 'round') {
    const x = realOf(args[0], node.name);
    return R(node.name === 'floor' ? Math.floor(x) : node.name === 'ceil' ? Math.ceil(x) : Math.round(x));
  }
  if (node.name === 'min' || node.name === 'max') {
    const xs = args.map(a => realOf(a, node.name));
    return R(node.name === 'min' ? Math.min(...xs) : Math.max(...xs));
  }
  if (node.name === 'gcd' || node.name === 'lcm' || node.name === 'mod') {
    if (args.length !== 2) fail(`${node.name} takes two whole numbers`);
    const [a, b] = args.map(x => realOf(x, node.name));
    if (!isInt(a) || !isInt(b)) fail(`${node.name} needs whole numbers`);
    const A = Math.round(a), B = Math.round(b);
    if (node.name === 'mod') { if (B === 0) fail('mod by zero'); return R(((A % B) + Math.abs(B)) % Math.abs(B)); }
    const g = (x, y) => (y === 0 ? Math.abs(x) : g(y, x % y));
    if (node.name === 'gcd') return R(g(A, B));
    return R(A === 0 || B === 0 ? 0 : Math.abs(A * B) / g(A, B));
  }
  if (node.name === 'angleAt' || node.name === 'triangle' || node.name === 'quad' || node.name === 'circle') return geometry(node.name, args);
  if (node.name === 'det') { if (args.length !== 1) fail('det takes one matrix'); return det(args[0]); }
  if (node.name === 'angle') { if (args.length !== 2) fail('angle takes two vectors'); return angleBetween(args[0], args[1]); }
  if (node.name === 'dot') { if (args.length !== 2) fail('dot takes two vectors'); return dot(args[0], args[1]); }
  const fn = REAL_FN[node.name];
  if (!fn) fail(`unknown function "${node.name}"`);
  if (args.length !== 1) fail(`${node.name} takes one argument`);
  return fn(toC(args[0]));
}

function evalBin(node, env) {
  const op = (node.op === '×' || node.op === '·') ? '*' : node.op;
  if (op === '∧' || op === '∨' || op === '⇒' || op === '⇔') {
    const a = evalNode(node.a, env), b = evalNode(node.b, env);
    if (typeof a !== 'boolean' || typeof b !== 'boolean') fail(`${op} needs true or false on both sides`);
    if (op === '∧') return a && b;
    if (op === '∨') return a || b;
    if (op === '⇒') return !a || b;
    return a === b;
  }
  if (op === '→' || op === '↔') {
    const a = evalNode(node.a, env), b = evalNode(node.b, env);
    if (typeof a !== 'boolean' || typeof b !== 'boolean') fail(`${op} needs true or false on both sides`);
    return op === '→' ? (!a || b) : (a === b);
  }
  if (op === '↦') fail('write a mapping as x∈{1, 2, 3} ↦ expression');
  if (op === '∝') return new Sym(node.src);
  if (op === '⊂' || op === '⊆' || op === '∪' || op === '∩') {
    return setOp(op, evalNode(node.a, env), evalNode(node.b, env));
  }
  if (op === '⊥' || op === '∥') return perpOrParallel(op, evalNode(node.a, env), evalNode(node.b, env));
  if (op === '∈') {
    const x = evalNode(node.a, env), S = evalNode(node.b, env);
    if (S instanceof FinSet) return hasNum(S, toC(x));
    if (S instanceof SetPred) {
      const r = evalNode(S.pred, { ...S.env, [S.name]: toC(x) });
      if (typeof r !== 'boolean') fail('a set rule must give true or false');
      return r;
    }
    if (!(S instanceof SetVal)) fail('∈ needs a set on the right, such as {1, 2, 3} or ℝ');
    return inSet(x, S.name);
  }
  if (op === '=' || op === '≠' || op === '≈' || op === '≡' || op === '<' || op === '>' || op === '≤' || op === '≥') {
    const a = evalNode(node.a, env), b = evalNode(node.b, env);
    return compare(op, a, b);
  }
  const a = evalNode(node.a, env), b = evalNode(node.b, env);
  if (a instanceof Vec || b instanceof Vec || a instanceof Mat || b instanceof Mat) return vecArith(op, a, b);
  const x = toC(a), y = toC(b);
  switch (op) {
    case '+': return add(x, y);
    case '-': return sub(x, y);
    case '±': return new FinSet([add(x, y), sub(x, y)]);
    case '∓': return new FinSet([sub(x, y), add(x, y)]);
    case '*': return mul(x, y);
    case '/': return div(x, y);
    case '^': return E.powC(x, y);
    default: fail(`cannot use ${op} here`);
  }
}

function vecArith(op, a, b) {
  if (a instanceof Mat && b instanceof Mat && op === '*') {
    const n = a.rows.length, m = b.rows[0].length, k = b.rows.length;
    if (a.rows[0].length !== k) fail('matrix sizes do not match');
    const rows = [];
    for (let i = 0; i < n; i++) {
      const row = [];
      for (let j = 0; j < m; j++) {
        let s = ZERO;
        for (let t = 0; t < k; t++) s = add(s, mul(a.rows[i][t], b.rows[t][j]));
        row.push(s);
      }
      rows.push(row);
    }
    return new Mat(rows);
  }
  if (a instanceof Vec && b instanceof Vec) {
    const x = a.items, y = b.items;
    if (x.length !== y.length) fail('vectors must have the same length');
    if (op === '+') return new Vec(x.map((v, i) => add(v, y[i])));
    if (op === '-') return new Vec(x.map((v, i) => sub(v, y[i])));
    fail(`${op} is not defined for two vectors (use ⟨u, v⟩ for the dot product)`);
  }
  if ((a instanceof Vec || a instanceof Mat) && !(b instanceof Vec || b instanceof Mat)) {
    const s = toC(b);
    if (op === '*') return scale(a, s);
    if (op === '/') return scale(a, div(ONE, s));
  }
  if (!(a instanceof Vec || a instanceof Mat) && (b instanceof Vec || b instanceof Mat)) {
    if (op === '*') return scale(b, toC(a));
  }
  fail(`${op} cannot combine these values`);
}
function scale(v, s) {
  if (v instanceof Vec) return new Vec(v.items.map(x => mul(x, s)));
  return new Mat(v.rows.map(r => r.map(x => mul(x, s))));
}

function compare(op, a, b) {
  if (a instanceof FinSet || b instanceof FinSet) {
    const same = equalSets(a, b);
    if (op === '=' || op === '≡') return same;
    if (op === '≠') return !same;
    fail(`${op} is not defined for sets`);
  }
  if (op === '=' || op === '≠' || op === '≈' || op === '≡') {
    if (typeof a === 'boolean' || typeof b === 'boolean') return op === '=' || op === '≡' ? a === b : a !== b;
    if (a instanceof SetVal || b instanceof SetVal) return op === '=' || op === '≡' ? a.name === b.name : a.name !== b.name;
    if (a instanceof Vec || b instanceof Vec) {
      const x = vecOf(a), y = vecOf(b);
      const same = x.length === y.length && x.every((v, i) => absC(sub(v, y[i])) <= 1e-9 * Math.max(1, absC(v)));
      return op === '≠' ? !same : same;
    }
    const x = toC(a), y = toC(b);
    const diff = absC(sub(x, y)), scaleOf = Math.max(1, absC(x), absC(y));
    if (op === '=' || op === '≡') return diff === 0 || diff <= 1e-12 * scaleOf;
    if (op === '≠') return !(diff === 0 || diff <= 1e-12 * scaleOf);
    return diff <= 1e-9 * scaleOf; // ≈
  }
  const x = realOf(a, 'comparison'), y = realOf(b, 'comparison');
  if (op === '<') return x < y;
  if (op === '>') return x > y;
  if (op === '≤') return x <= y;
  return x >= y;
}

// Membership in ℝ, ℂ, ℤ, ℕ, ℚ.
function inSet(x, name) {
  if (name === 'empty') return false;
  if (x instanceof Vec || x instanceof Mat) fail('set membership is for numbers');
  if (typeof x === 'boolean' || x instanceof SetVal) fail('set membership is for numbers');
  const c = toC(x);
  const real = Math.abs(c.im) <= 1e-12;
  if (name === 'C') return true;
  if (name === 'R') return real;
  if (!real) return false;
  if (name === 'Z') return isInt(c.re);
  if (name === 'N') return isInt(c.re) && c.re >= 0;
  if (name === 'Q') return isRational(c.re);
  return false;
}
function isRational(x) {
  if (!Number.isFinite(x)) return false;
  // A number is taken as rational if a fraction with a denominator up to 10000 matches it to 1e-12.
  for (let q = 1; q <= 10000; q++) {
    const p = Math.round(x * q);
    if (Math.abs(p / q - x) <= 1e-12 * Math.max(1, Math.abs(x))) return true;
  }
  return false;
}

function series(node, env) {
  const lo = realOf(evalNode(node.lo, env), 'lower bound');
  const hiVal = evalNode(node.hi, env);
  const hi = realOf(hiVal, 'upper bound');
  if (!isInt(lo)) fail('the lower bound of ∑ or ∏ must be a whole number');
  const isProd = node.t === 'prod';
  const LIMIT = 1e6;
  if (hi === Infinity && !isProd) {
    // sums to infinity are reported only when the terms settle quickly
    let s = ZERO, last = ZERO;
    for (let k = Math.round(lo); k < Math.round(lo) + LIMIT; k++) {
      last = toC(evalNode(node.body, { ...env, [node.name]: R(k) }));
      s = add(s, last);
      if (absC(last) < 1e-14 * Math.max(1, absC(s)) && k > lo + 50) return s;
    }
    fail('the sum does not settle within the limit');
  }
  if (!isInt(hi) && hi !== Infinity) fail('the upper bound must be a whole number');
  if (hi - lo > LIMIT) fail(`at most ${LIMIT} terms are allowed`);
  let acc = isProd ? ONE : ZERO;
  for (let k = Math.round(lo); k <= Math.round(hi); k++) {
    const term = toC(evalNode(node.body, { ...env, [node.name]: R(k) }));
    acc = isProd ? mul(acc, term) : add(acc, term);
  }
  return acc;
}

function evalNabla(node, env) {
  if (!node.at) fail('nabla needs a point, for example ∇(x^2*y) at (1, 2, 0)');
  const p = vecOf(evalNode(node.at, env));
  if (p.length !== 3) fail('the point must have three coordinates (x, y, z)');
  const names = ['x', 'y', 'z'];
  const base = { ...env, x: p[0], y: p[1], z: p[2] };
  const comp = (v, i) => (v instanceof Vec ? v.items[i] : (i === 0 ? toC(v) : fail('expected a vector field')));
  const field = v => toC(v);
  const F = fn => (e => fn(e));

  if (node.op === 'grad') {
    const f = F(e => field(evalNode(node.arg, e)));
    return new Vec(names.map(n => partial(f, base, n)));
  }
  if (node.op === 'lap') {
    const f = F(e => field(evalNode(node.arg, e)));
    return names.reduce((s, n) => add(s, secondPartial(f, base, n)), ZERO);
  }
  if (node.op === 'div') {
    let s = ZERO;
    names.forEach((n, i) => {
      const comp_i = e => comp(evalNode(node.arg, e), i);
      s = add(s, partial(comp_i, base, n));
    });
    return s;
  }
  if (node.op === 'curl') {
    const Fx = e => comp(evalNode(node.arg, e), 0), Fy = e => comp(evalNode(node.arg, e), 1), Fz = e => comp(evalNode(node.arg, e), 2);
    return new Vec([
      sub(partial(Fz, base, 'y'), partial(Fy, base, 'z')),
      sub(partial(Fx, base, 'z'), partial(Fz, base, 'x')),
      sub(partial(Fy, base, 'x'), partial(Fx, base, 'y'))
    ]);
  }
  fail('unknown nabla operation');
}

// Geometry: ∠(A, B, C) is the angle at B (radians); △(A, B, C) and □(A, B, C, D) are areas; ○(r) is the area of a circle.
function geometry(name, args) {
  if (name === 'circle') {
    if (args.length !== 1) fail('○ takes one radius, such as ○(2)');
    const r = realOf(args[0], 'radius');
    return R(Math.PI * r * r);
  }
  const points = args.map(v => {
    const items = vecOf(v);
    if (items.length !== 2) fail('points need two coordinates, such as (0, 0)');
    return items.map(c => realOf(c, 'coordinate'));
  });
  if (name === 'angleAt') {
    if (points.length !== 3) fail('∠ takes three points, with the angle at the middle one: ∠(A, B, C)');
    const [A, B, C] = points;
    const u = [A[0] - B[0], A[1] - B[1]], w = [C[0] - B[0], C[1] - B[1]];
    const nu = Math.hypot(...u), nw = Math.hypot(...w);
    if (nu === 0 || nw === 0) fail('the angle needs two different points');
    return R(Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / (nu * nw)))));
  }
  if (name === 'triangle') {
    if (points.length !== 3) fail('△ takes three corners, such as △((0,0), (4,0), (0,3))');
    const [A, B, C] = points;
    return R(Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])) / 2);
  }
  if (points.length !== 4) fail('□ takes four corners in order, such as □((0,0), (2,0), (2,3), (0,3))');
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const p = points[i], q = points[(i + 1) % 4];
    sum += p[0] * q[1] - q[0] * p[1];
  }
  return R(Math.abs(sum) / 2);
}

// ---------- output ----------
const trim = s => s.replace(/(\.\d*?)0+(e|$)/, '$1$2').replace(/\.(e|$)/, '$1');
function fmt(v) {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Sym) return v.text;
  if (v instanceof SetVal) return v.name === 'empty' ? '∅' : v.name;
  if (v instanceof FinSet) return v.items.length ? `{${v.items.map(fmt).join(', ')}}` : '∅';
  if (v instanceof SetPred) return `{${v.name} | ${v.src}}`;
  if (v instanceof Vec) return `(${v.items.map(fmt).join(', ')})`;
  if (v instanceof Mat) return `[${v.rows.map(r => `[${r.map(fmt).join(', ')}]`).join(', ')}]`;
  const c = toC(v);
  const num = x => {
    if (!Number.isFinite(x)) return String(x);
    if (Math.abs(x) >= 1e15 || (Math.abs(x) < 1e-10 && x !== 0)) return x.toExponential(9);
    return trim(x.toPrecision(10));
  };
  if (Math.abs(c.im) <= 1e-12 * Math.max(1, Math.abs(c.re))) return num(c.re);
  if (Math.abs(c.re) <= 1e-12 * Math.max(1, Math.abs(c.im))) return `${num(c.im)}i`;
  return `${num(c.re)} ${c.im < 0 ? '-' : '+'} ${num(Math.abs(c.im))}i`;
}

// Evaluates a formula. Returns { ok, text, error } for display, and never throws.
function evaluate(src, vars = {}) {
  try {
    const { tree } = E.parse(src);
    // Whole numbers, decimals and fractions are worked out exactly when possible.
    if (Object.keys(vars).length === 0) {
      const exact = tryExact(tree);
      if (exact) return exact;
    }
    const env = {};
    for (const [k, v] of Object.entries(vars)) env[k] = toC(v);
    const result = evalNode(tree, env);
    if (result && typeof result === 'object' && 'value' in result && 'error' in result) {
      const errText = result.error > 0 ? ` (error about ${result.error.toExponential(1)})` : '';
      return { ok: true, text: `${fmt(result.value)}${errText}`, value: result.value };
    }
    return { ok: true, text: fmt(result), value: result };
  } catch (error) {
    if (error instanceof MathError) return { ok: false, error: error.message };
    return { ok: false, error: 'could not work that out' };
  }
}

// Parses a formula once and returns a function of the variables, for the solver to call many times.
function compileNumeric(src) {
  const { tree } = E.parse(src);
  return vars => {
    const env = {};
    for (const [k, v] of Object.entries(vars)) env[k] = toC(v);
    return toC(evalNode(tree, env));
  };
}

module.exports = { evaluate, fmt, det, integrate, inSet, compileNumeric };
