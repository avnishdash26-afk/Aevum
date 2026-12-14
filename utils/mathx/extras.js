'use strict';
// More maths: quadratic equations with letters, factoring over fractions, probability, vectors, eigenvectors and AX = B.
const E = require('./engine');
const { Q, fromAST, ratFromAST, variablesIn, showPoly, simplify, Poly, NotPoly } = require('./poly');
const M = require('./more');
const { evaluate } = require('./evaluator');
const { solveForLetter } = require('./calculus');

const qAdd = (a, b) => new Q(a.n * b.d + b.n * a.d, a.d * b.d);
const qMul = (a, b) => new Q(a.n * b.n, a.d * b.d);
const qNeg = a => new Q(-a.n, a.d);
const qDiv = (a, b) => { if (b.n === 0n) throw new Error('division by zero'); return new Q(a.n * b.d, a.d * b.n); };
const qSub = (a, b) => qAdd(a, qNeg(b));
const qCmp = (a, b) => { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; };
const showQ = q => (q.d === 1n ? q.n.toString() : `${q.n}/${q.d}`);
const wrap = (text) => (/^[A-Za-z0-9.]+$/.test(text) ? text : `(${text})`);

// ---------- quadratic equations with letters ----------
// "a*x^2 + b*x + c = 0" for x, with letters a, b, c: x = (-b ± sqrt(b^2 - 4ac)) / (2a).
// Returns null when the equation is not quadratic in that letter, so the straight-line solver can take it.
function quadraticWithLetters(equation, unknown) {
  const parts = String(equation).split('=').map(s => s.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, error: 'an equation needs exactly one =' };
  // Anything that is not quadratic in the unknown is left to the other solvers (returned as null).
  let tree;
  try { tree = E.parse(`(${parts[0]})-(${parts[1]})`).tree; } catch (error) { return null; }
  const others = variablesIn(tree).filter(n => n !== unknown);
  if (!others.length) return null;
  let p;
  try { p = ratFromAST(tree, [unknown, ...others])[0]; } catch (error) { return null; }
  const coef = [new Poly(others.length), new Poly(others.length), new Poly(others.length)];
  for (const [k, c] of p.t) {
    const e = k.split(',').map(Number);
    if (e[0] > 2) return null;
    coef[e[0]].t.set(e.slice(1).join(','), c);
  }
  const [C0, B, A] = coef;
  if (!A.t.size) return null;
  const tidy = poly => { const r = simplify(showPoly(poly, others)); return r.ok ? r.text : showPoly(poly, others); };
  const aT = tidy(A), cT = C0.t.size ? tidy(C0) : '0';
  const wrap = t => (/^[A-Za-z0-9.]+$/.test(t) ? t : `(${t})`);
  // Straight form when there is no linear term: x = ±sqrt(-c/a).
  if (!B.t.size) {
    const ratio = simplify(`(-(${cT}))/(${aT})`);
    const inside = ratio.ok ? ratio.text : `-(${cT})/(${aT})`;
    return { ok: true, text: `${unknown} = ±sqrt(${inside})` };
  }
  const bT = tidy(B);
  const disc = simplify(`(${bT})^2 - 4*(${aT})*(${cT})`);
  const d = disc.ok ? disc.text : `(${bT})^2 - 4*(${aT})*(${cT})`;
  const den = simplify(`2*${wrap(aT)}`);
  const denom = den.ok ? den.text : `2*${wrap(aT)}`;
  const minusB = `-${wrap(bT)}`;
  return { ok: true, text: `${unknown} = (${minusB} ± sqrt(${d}))/(${denom})` };
}

// ---------- factoring over the fractions ----------
// Splits a polynomial in one letter into factors (x - r) for every rational root r, and what is left.
function factorPoly(text) {
  let tree;
  try { tree = E.parse(text).tree; } catch (error) { return { ok: false, error: error.message }; }
  const vars = variablesIn(tree);
  if (vars.length !== 1) return { ok: false, error: 'factoring is for one letter at a time' };
  const v = vars[0];
  let p;
  try { p = fromAST(tree, [v]); } catch (error) { return { ok: false, error: 'only polynomials can be factored here' }; }
  const deg = p.totalDegree();
  if (deg < 1) return { ok: false, error: 'there is nothing to factor' };
  // Coefficients, highest power first, as whole numbers (fractions are cleared first).
  const coeffs = [];
  for (let d = deg; d >= 0; d--) coeffs.push(p.t.get(String(d)) || new Q(0n));
  let mult = 1n;
  for (const c of coeffs) mult = (mult * c.d) / M.gcdBig(mult, c.d);
  let cur = coeffs.map(c => new Q(c.n * (mult / c.d)));
  const lead = cur[0];
  const evalAt = (cs, r) => cs.reduce((s, c) => qAdd(qMul(s, r), c), new Q(0n));
  const dividesOf = n => { const a = n < 0n ? -n : n; if (a === 0n) return []; return M.divisors(a) || []; };
  const roots = [];
  let progress = true;
  while (progress && cur.length >= 2) {
    progress = false;
    const constant = cur[cur.length - 1].n;
    if (constant === 0n) { roots.push(new Q(0n)); cur = cur.slice(0, -1); progress = true; continue; }
    const ps = dividesOf(constant), qs = dividesOf(cur[0].n);
    search: for (const pp of ps) for (const qq of qs) for (const sign of [1n, -1n]) {
      const r = new Q(sign * pp, qq);
      if (evalAt(cur, r).n !== 0n) continue;
      const out = [cur[0]];
      for (let i = 1; i < cur.length; i++) out.push(qAdd(cur[i], qMul(out[i - 1], r)));
      roots.push(r);
      cur = out.slice(0, -1);
      progress = true;
      break search;
    }
  }
  const rootText = r => {
    const neg = r.n < 0n, a = neg ? -r.n : r.n;
    const val = r.d === 1n ? a.toString() : `(${a}/${r.d})`;
    if (r.n === 0n) return `${v}`;
    return neg ? `${v} + ${val}` : `${v} - ${val}`;
  };
  // What is left after taking out all the rational roots (irreducible over the fractions).
  let rest = '';
  if (cur.length >= 2) {
    const monic = cur.map(c => qDiv(c, lead));
    const terms = [];
    monic.forEach((c, i) => {
      if (c.n === 0n) return;
      const e = monic.length - 1 - i;
      const a = c.n < 0n ? -c.n : c.n;
      const coefText = a === 1n && e > 0 ? '' : (c.d === 1n ? a.toString() : `(${a}/${c.d})`);
      const mono = e === 0 ? '' : e === 1 ? v : `${v}^${e}`;
      const sign = terms.length === 0 ? (c.n < 0n ? '-' : '') : (c.n < 0n ? ' - ' : ' + ');
      terms.push(`${sign}${coefText}${mono}`);
    });
    rest = `(${terms.join('')})`;
  }
  const constantText = lead.d === 1n && lead.n === 1n ? '' : lead.d === 1n ? lead.n.toString() : showQ(lead);
  const pieces = [];
  if (constantText) pieces.push(constantText);
  for (const r of roots) pieces.push(`(${rootText(r)})`);
  if (rest) pieces.push(rest);
  return { ok: true, text: pieces.join('') || '1' };
}

// ---------- probability ----------
const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
const normalCdf = (x, mu, sigma) => 0.5 * (1 + E_erf((x - mu) / (sigma * Math.SQRT2)));
function E_erf(x) { return require('./engine').erfReal(x); }
function binomialProb(n, k, p) {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0 || k > n) return null;
  if (p < 0 || p > 1) return null;
  return choose(n, k) * p ** k * (1 - p) ** (n - k);
}
function poissonProb(k, lambda) {
  if (!Number.isInteger(k) || k < 0 || lambda < 0) return null;
  let f = 1;
  for (let i = 2; i <= k; i++) f *= i;
  return Math.exp(-lambda) * lambda ** k / f;
}

// ---------- vectors ----------
function crossProduct(a, b) {
  if (a.length !== 3 || b.length !== 3) return null;
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// ---------- eigenvectors (real eigenvalues, numerical) ----------
// A vector v with (A - λI)v = 0, found by Gaussian elimination. Returns the normalised vector, or null.
function eigenvector(A, lambda) {
  const n = A.length;
  const M2 = A.map((row, i) => row.map((x, j) => x - (i === j ? lambda : 0)));
  const piv = [];
  let r = 0;
  for (let c = 0; c < n && r < n; c++) {
    let best = r;
    for (let i = r + 1; i < n; i++) if (Math.abs(M2[i][c]) > Math.abs(M2[best][c])) best = i;
    if (Math.abs(M2[best][c]) < 1e-9) continue;
    [M2[r], M2[best]] = [M2[best], M2[r]];
    const pv = M2[r][c];
    M2[r] = M2[r].map(x => x / pv);
    for (let i = 0; i < n; i++) if (i !== r) { const f = M2[i][c]; M2[i] = M2[i].map((x, k) => x - f * M2[r][k]); }
    piv.push(c);
    r++;
  }
  const free = [];
  for (let c = 0; c < n; c++) if (!piv.includes(c)) free.push(c);
  if (!free.length) return null;
  const v = new Array(n).fill(0);
  v[free[0]] = 1;
  piv.forEach((c, i) => { v[c] = -M2[i][free[0]]; });
  const norm = Math.hypot(...v);
  return v.map(x => x / norm);
}


// ---------- factoring with letters ----------
// a·x² + b·x + c with letters a, b, c: a(x - r1)(x - r2), with r1, r2 from the quadratic formula.
function factorWithLetters(text, unknown) {
  let tree;
  try { tree = E.parse(text).tree; } catch (error) { return null; }
  const others = variablesIn(tree).filter(n => n !== unknown);
  if (!others.length) return null;
  let p;
  try { p = ratFromAST(tree, [unknown, ...others])[0]; } catch (error) { return null; }
  const coef = [new Poly(others.length), new Poly(others.length), new Poly(others.length)];
  for (const [k, c] of p.t) {
    const e = k.split(',').map(Number);
    if (e[0] > 2) return null;
    coef[e[0]].t.set(e.slice(1).join(','), c);
  }
  const [C0, B, A] = coef;
  if (!A.t.size) return null;
  const tidy = poly => { const r = simplify(showPoly(poly, others)); return r.ok ? r.text : showPoly(poly, others); };
  const aT = tidy(A), bT = B.t.size ? tidy(B) : '0', cT = C0.t.size ? tidy(C0) : '0';
  const wrapT = t => (/^[A-Za-z0-9.]+$/.test(t) ? t : `(${t})`);
  const d = (simplify(`(${bT})^2 - 4*(${aT})*(${cT})`).text) || `(${bT})^2 - 4*(${aT})*(${cT})`;
  const dT = simplify(`(${bT})^2 - 4*(${aT})*(${cT})`);
  const disc = dT.ok ? dT.text : d;
  const twoA = simplify(`2*${wrapT(aT)}`);
  const den = twoA.ok ? twoA.text : `2*${wrapT(aT)}`;
  const minusB = B.t.size ? `-${wrapT(bT)}` : '0';
  const sq = `sqrt(${disc})`;
  const plusPart = B.t.size ? `(${minusB} + ${sq})/(${den})` : `${sq}/(${den})`;
  const minusPart = B.t.size ? `(${minusB} - ${sq})/(${den})` : `-${sq}/(${den})`;
  const r1 = simplify(plusPart), r2 = simplify(minusPart);
  const root1 = r1.ok ? r1.text : plusPart;
  const root2 = r2.ok ? r2.text : minusPart;
  const lead = A.t.size === 1 && A.t.has(zeroKeyOf(others)) && A.constantValue().n === 1n && A.constantValue().d === 1n ? '' : `${wrapT(aT)}`;
  return { ok: true, text: `${lead}(${unknown} - ${wrapT(root1)})(${unknown} - ${wrapT(root2)})` };
}
const zeroKeyOf = others => (others.length ? new Array(others.length).fill(0).join(',') : '');

// ---------- linear systems with letters (Cramer's rule, up to three unknowns) ----------
function detText(Mx) {
  const n = Mx.length;
  if (n === 1) return Mx[0][0];
  if (n === 2) return `(${Mx[0][0]})*(${Mx[1][1]}) - (${Mx[0][1]})*(${Mx[1][0]})`;
  const minor = (r, c) => Mx.filter((_, i) => i !== r).map(row => row.filter((_, j) => j !== c));
  return Array.from({ length: n }, (_, c) => `${c % 2 ? '-' : '+'} (${Mx[0][c]})*(${detText(minor(0, c))})`).join(' ');
}
function symbolicSystem(equations, unknowns) {
  const n = unknowns.length;
  if (n < 2 || n > 4) return { ok: false, error: 'symbolic systems are solved for two to four unknowns' };
  if (equations.length !== n) return { ok: false, error: `${n} unknowns need ${n} equations` };
  const trees = equations.map(eq => {
    const parts = String(eq).split('=').map(s => s.trim());
    if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error(`"${eq}" is not an equation with one =`);
    return E.parse(`(${parts[0]})-(${parts[1]})`).tree;
  });
  const others = [...new Set(trees.flatMap(t => variablesIn(t)))].filter(v => !unknowns.includes(v));
  const vars = [...unknowns, ...others];
  const polys = trees.map(t => ratFromAST(t, vars)[0]);
  const A = polys.map(() => unknowns.map(() => new Poly(others.length)));
  const bCon = polys.map(() => new Poly(others.length));
  for (let i = 0; i < polys.length; i++) {
    for (const [k, c] of polys[i].t) {
      const e = k.split(',').map(Number);
      const uDeg = e.slice(0, n).reduce((s, v) => s + v, 0);
      const key = e.slice(n).join(',');
      if (uDeg === 0) bCon[i].t.set(key, bCon[i].t.get(key) ? qAdd(bCon[i].t.get(key), c) : c);
      else if (uDeg === 1) {
        const j = e.slice(0, n).findIndex(v => v === 1);
        A[i][j].t.set(key, A[i][j].t.get(key) ? qAdd(A[i][j].t.get(key), c) : c);
      } else return { ok: false, error: 'the equations are not linear in the unknowns' };
    }
  }
  const txt = P => (P.t.size ? showPoly(P, others) : '0');
  const wrapT = t => (/^[A-Za-z0-9.]+$/.test(t) ? t : `(${t})`);
  const Mx = A.map(row => row.map(txt));
  const rhs = bCon.map(P => txt(P.neg()));
  const D = detText(Mx);
  const tidyNum = t => {
    if (!/[A-Za-z]/.test(t)) { const r = evaluate(t); return r.ok ? r.text : t; }
    const s = simplify(t);
    return s.ok ? s.text : t;
  };
  const denom0 = tidyNum(D);
  if (denom0 === '0') return { ok: true, text: 'no unique solution: the determinant is 0' };
  const denom = denom0;
  const parts = unknowns.map((name, j) => {
    const Mj = Mx.map((row, i) => row.map((c, k) => (k === j ? rhs[i] : c)));
    const numT = detText(Mj);
    const whole = simplify(`(${numT})/(${denom})`);
    if (whole.ok) return `${name} = ${whole.text.replace(/ \(common factors.*\)$/, '')}`;
    return `${name} = ${wrapT(tidyNum(numT))}/${wrapT(denom)}`;
  });
  return { ok: true, text: parts.join(', ') };
}

// ---------- truth tables ----------
// Words and arrows that people type, turned into the logic symbols.
const LOGIC_WORDS = text => String(text)
  .replace(/<=>|<->|\biff\b/gi, ' ⇔ ')
  .replace(/=>|->|\bimplies\b/gi, ' ⇒ ')
  .replace(/\band\b|&&/gi, ' ∧ ')
  .replace(/\bor\b|\|\|/gi, ' ∨ ')
  .replace(/\bnot\b|!(?!=)/gi, ' ¬');

function truthTable(input) {
  const text = LOGIC_WORDS(input).replace(/\s+/g, ' ').trim();
  let tree;
  try { tree = E.parse(text).tree; } catch (error) { return { ok: false, error: error.message }; }
  const names = variablesIn(tree);
  if (!names.length) return { ok: false, error: 'a truth table needs letters, such as p ∧ q' };
  if (names.length > 5) return { ok: false, error: 'a truth table works for up to 5 letters' };
  const rows = [];
  for (let bits = 0; bits < 2 ** names.length; bits++) {
    let replaced = text;
    const values = names.map((name, i) => {
      const truth = ((bits >> (names.length - 1 - i)) & 1) === 1;
      replaced = replaced.replace(new RegExp(`(?<![A-Za-zα-ωΑ-Ω])${name}(?![A-Za-zα-ωΑ-Ω])`, 'g'), truth ? '(1 < 2)' : '(1 > 2)');
      return truth ? 'T' : 'F';
    });
    const r = evaluate(replaced);
    if (!r.ok) return { ok: false, error: r.error };
    rows.push(`${values.join('  ')}  →  ${r.text === 'true' ? 'T' : r.text === 'false' ? 'F' : r.text}`);
  }
  return { ok: true, text: `${names.join('  ')}  →  ${text}\n${rows.join('\n')}` };
}

// The complex eigenvector for a complex eigenvalue: a null vector of (A - λI), with complex entries.
function eigenvectorComplex(A, lambda) {
  const n = A.length;
  const Mx = A.map((row, i) => row.map((v, j) => E.sub(new E.C(v, 0), i === j ? lambda : new E.C(0, 0))));
  const piv = [];
  let r = 0;
  for (let col = 0; col < n && r < n; col++) {
    let best = r;
    for (let i = r + 1; i < n; i++) if (E.absC(Mx[i][col]) > E.absC(Mx[best][col])) best = i;
    if (E.absC(Mx[best][col]) < 1e-9) continue;
    [Mx[r], Mx[best]] = [Mx[best], Mx[r]];
    const pv = Mx[r][col];
    Mx[r] = Mx[r].map(z => E.div(z, pv));
    for (let i = 0; i < n; i++) if (i !== r) { const f = Mx[i][col]; Mx[i] = Mx[i].map((z, k) => E.sub(z, E.mul(f, Mx[r][k]))); }
    piv.push(col);
    r++;
  }
  const free = [];
  for (let col = 0; col < n; col++) if (!piv.includes(col)) free.push(col);
  if (!free.length) return null;
  const v = new Array(n).fill(null).map(() => new E.C(0, 0));
  v[free[0]] = new E.C(1, 0);
  piv.forEach((col, i) => { v[col] = E.mul(new E.C(-1, 0), Mx[i][free[0]]); });
  const norm = Math.sqrt(v.reduce((s, z) => s + E.absC(z) ** 2, 0));
  return v.map(z => new E.C(z.re / norm, z.im / norm));
}

// A linear inequality in one letter, with other letters: split into cases by the sign of the letter that multiplies x.
function linearInequalityWithLetters(text, unknown) {
  const m = /^(.+?)\s*(<=|>=|≤|≥|<|>)\s*(.+)$/.exec(text);
  if (!m) return null;
  const sym = { '<=': '≤', '≤': '≤', '>=': '≥', '≥': '≥', '<': '<', '>': '>' }[m[2]];
  const flip = { '<': '>', '>': '<', '≤': '≥', '≥': '≤' }[sym];
  let tree;
  try { tree = E.parse(`(${m[1]})-(${m[3]})`).tree; } catch (error) { return null; }
  const others = variablesIn(tree).filter(n => n !== unknown);
  if (!others.length) return null;
  let p;
  try { p = ratFromAST(tree, [unknown, ...others])[0]; } catch (error) { return null; }
  const A = new Poly(others.length), B = new Poly(others.length);
  for (const [k, c] of p.t) {
    const e = k.split(',').map(Number);
    if (e[0] > 1) return null;
    (e[0] === 1 ? A : B).t.set(e.slice(1).join(','), c);
  }
  if (!A.t.size) return null;
  const txt = P => (P.t.size ? showPoly(P, others) : '0');
  const aT = txt(A), bT = txt(B);
  const bound = simplify(`(-(${bT}))/(${aT})`);
  const bnd = bound.ok ? bound.text.replace(/ \(common factors.*\)$/, '') : `(-(${bT}))/(${aT})`;
  return [
    `if ${aT} > 0: ${unknown} ${sym} ${bnd}`,
    `if ${aT} < 0: ${unknown} ${flip} ${bnd}`,
    `if ${aT} = 0: every ${unknown} when ${bT} ${sym} 0, otherwise no ${unknown}`
  ].join('\n');
}

// Equations with letters in one of three forms: x^n = a, e^u = a, ln u = a. The unknown must appear as in the form.
// Real values only; a power with an even n gives ± roots.
function specialForms(equation, unknown) {
  const parts = String(equation).split('=').map(s => s.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let [lhs, rhs] = parts;
  const hasX = t => variablesIn(E.parse(t).tree).includes(unknown);
  if (!hasX(lhs) && hasX(rhs)) [lhs, rhs] = [rhs, lhs];
  if (hasX(rhs)) return null;
  let tree;
  try { tree = E.parse(lhs).tree; } catch (error) { return null; }
  const showR = rhs;
  // x^n = a
  if (tree.t === 'bin' && tree.op === '^' && tree.a.t === 'var' && tree.a.name === unknown && tree.b.t === 'num' && Number.isInteger(tree.b.v) && tree.b.v >= 2) {
    const n = tree.b.v;
    const root = `(${showR})^(1/${n})`;
    if (n % 2 === 1) return { ok: true, text: `${unknown} = ${root} (the real root)` };
    return { ok: true, text: `${unknown} = ±${root}` };
  }
  // e^u = a  →  u = ln(a), and ln u = a  →  u = e^a. The ln or exp is put in as a temporary letter, then written back.
  const used = new Set([...variablesIn(tree), ...variablesIn(E.parse(showR).tree)]);
  const sym = ['ψ', 'ω', 'μ', 'ν', 'κ'].find(s => !used.has(s));
  const solveWith = (inner, wrapper) => {
    const r = solveForLetter(`${showOf(inner)} = ${sym}`, unknown);
    if (!r.ok) return null;
    return { ok: true, text: r.text.replace(new RegExp(sym, 'g'), `(${wrapper}(${showR}))`) };
  };
  if (tree.t === 'call' && tree.name === 'exp' && tree.args.length === 1) return solveWith(tree.args[0], 'ln');
  if (tree.t === 'call' && (tree.name === 'ln' || tree.name === 'log') && tree.args.length === 1) return solveWith(tree.args[0], 'exp');
  return null;
}
const showOf = node => require('./identities').show(node);

// A quadratic inequality a·x² + b·x + c (<, >, ≤, ≥) 0 with letters: cases by the sign of a and of the discriminant b² - 4ac.
function quadraticInequalityWithLetters(text, unknown) {
  const m = /^(.+?)\s*(<=|>=|≤|≥|<|>)\s*(.+)$/.exec(text);
  if (!m) return null;
  const op = { '<=': '≤', '≤': '≤', '>=': '≥', '≥': '≥', '<': '<', '>': '>' }[m[2]];
  let tree;
  try { tree = E.parse(`(${m[1]})-(${m[3]})`).tree; } catch (error) { return null; }
  const others = variablesIn(tree).filter(n => n !== unknown);
  if (!others.length) return null;
  let p;
  try { p = ratFromAST(tree, [unknown, ...others])[0]; } catch (error) { return null; }
  const coef = [new Poly(others.length), new Poly(others.length), new Poly(others.length)];
  for (const [k, c] of p.t) {
    const e = k.split(',').map(Number);
    if (e[0] > 2) return null;
    coef[e[0]].t.set(e.slice(1).join(','), c);
  }
  const [C0, B, A] = coef;
  if (!A.t.size) return null;
  const tidy = poly => (poly.t.size ? (() => { const r = simplify(showPoly(poly, others)); return r.ok ? r.text : showPoly(poly, others); })() : '0');
  const aT = tidy(A), bT = tidy(B), cT = tidy(C0);
  const wrapT = t => (/^[A-Za-z0-9.]+$/.test(t) ? t : `(${t})`);
  const dS = simplify(`(${bT})^2 - 4*(${aT})*(${cT})`);
  const D = dS.ok ? dS.text : `(${bT})^2 - 4*(${aT})*(${cT})`;
  // Twice a, written plainly: 2 for a = 1, 2a for a letter.
  const twoAText = `2*${wrapT(aT)}`;
  const twoAS = /[A-Za-zα-ωΑ-Ω]/.test(aT) ? simplify(twoAText) : evaluate(twoAText);
  const twoA = twoAS.ok ? twoAS.text : twoAText;
  const minusB = B.t.size ? `-${wrapT(bT)}` : '';
  const rootOf = sign => `(${minusB} ${sign} sqrt(${D}))/(${twoA})`.replace('( ', '(').replace(/\(\s*\+/, '(');
  const apos = { lo: rootOf('-'), hi: rootOf('+') };   // a > 0: the smaller root first
  const aneg = { lo: rootOf('+'), hi: rootOf('-') };   // a < 0: dividing by a flips the order
  const u = unknown;
  const mid = `${u} = ${minusB ? minusB : '0'}/(${twoA})`;
  // What each case gives, for each inequality. "outside" means below the smaller root or above the larger one.
  const outside = r => `${u} < ${r.lo} or ${u} > ${r.hi}`, outsideEq = r => `${u} ≤ ${r.lo} or ${u} ≥ ${r.hi}`;
  const between = r => `${r.lo} < ${u} < ${r.hi}`, betweenEq = r => `${r.lo} ≤ ${u} ≤ ${r.hi}`;
  const notAt = `${u} ≠ ${minusB ? `${minusB}/(${twoA})` : '0'}`;
  const table = {
    '>': { pos: [outside(apos), notAt, 'every ' + u], neg: [between(aneg), 'no ' + u, 'no ' + u] },
    '<': { pos: [between(apos), 'no ' + u, 'no ' + u], neg: [outside(aneg), notAt, 'every ' + u] },
    '≥': { pos: [outsideEq(apos), 'every ' + u, 'every ' + u], neg: [betweenEq(aneg), mid, 'no ' + u] },
    '≤': { pos: [betweenEq(apos), mid, 'no ' + u], neg: [outsideEq(aneg), 'every ' + u, 'every ' + u] }
  }[op];
  const cases = [];
  const aNumeric = A.isConstant();
  const aSign = aNumeric ? (A.constantValue().n > 0n ? 'pos' : 'neg') : null;
  const emit = (sign, list) => {
    const cond = aNumeric ? '' : `${aT} ${sign === 'pos' ? '>' : '<'} 0 and `;
    cases.push(`if ${cond}D > 0: ${list[0]}`);
    cases.push(`if ${cond}D = 0: ${list[1]}`);
    cases.push(`if ${cond}D < 0: ${list[2]}`);
  };
  if (aNumeric) emit(aSign, table[aSign]);
  else { emit('pos', table.pos); emit('neg', table.neg); cases.push(`if ${aT} = 0: it becomes ${bT}*${u} + ${cT} ${op} 0, a straight-line inequality`); }
  return `D = ${D}\n${cases.join('\n')}`;
}

// ---------- nonlinear systems with letters (two unknowns, by substitution) ----------
// Replaces the letter `name` in a formula by (replacement), reading whole letters only.
const substituteText = (text, name, replacement) =>
  String(text).replace(new RegExp(`(?<![A-Za-zα-ωΑ-Ω])${name}(?![A-Za-zα-ωΑ-Ω])`, 'g'), `(${replacement})`);

// The two answers of a quadratic written with ±, as plain expressions.
function rootsOf(answerText) {
  const body = answerText.slice(answerText.indexOf('=') + 1).trim().replace(/-\(-([A-Za-zα-ωΑ-Ω]+)\)/g, '$1');
  if (body.includes('±')) return [body.replace('±', '+').replace(/^\(\s*\+/, '('), body.replace('±', '-').replace(/^\(\s*\+/, '(')];
  return [body];
}

// Two equations in two unknowns where one of them is linear in one unknown: solve that one, substitute, and solve the rest.
function symbolicNonlinear(equations, unknowns) {
  if (equations.length !== 2 || unknowns.length !== 2) return null;
  const sides = equations.map(eq => {
    const parts = String(eq).split('=').map(s => s.trim());
    return parts.length === 2 && parts[0] && parts[1] ? parts : null;
  });
  if (sides.some(s => !s)) return null;
  for (const [ai, bi] of [[0, 1], [1, 0]]) {
    for (const u of unknowns) {
      const v = unknowns.find(w => w !== u);
      const lin = solveForLetter(equations[ai], u);
      if (!lin.ok) continue;
      const [uExpr] = rootsOf(lin.text);
      const [bl, br] = sides[bi];
      const eqV = `${substituteText(bl, u, uExpr)} = ${substituteText(br, u, uExpr)}`;
      let vAnswers = quadraticWithLetters(eqV, v);
      if (!vAnswers) {
        const s = solveForLetter(eqV, v);
        if (!s.ok) continue;
        vAnswers = s;
      }
      const vRoots = rootsOf(vAnswers.text).map(r => r.replace(/^\(\s*\+\s*/, '(').replace(/^\+\s*/, ''));
      const pairs = vRoots.map(vr => {
        const uVal = substituteText(uExpr, v, vr);
        return `${u} = ${simplify(uVal).ok ? simplify(uVal).text : uVal}, ${v} = ${simplify(vr).ok ? simplify(vr).text : vr}`;
      });
      return { ok: true, text: pairs.join(' ; ') };
    }
  }
  return null;
}

// ---------- systems of any size with letters (substitution, one unknown removed at each step) ----------
// Solves one equation in one unknown with letters. Returns the list of expressions for it, or null.
function singleWithLetters(equation, unknown) {
  const q = quadraticWithLetters(equation, unknown);
  if (q && q.ok) return rootsOf(q.text);
  const sp = specialForms(equation, unknown);
  if (sp && sp.ok) return [sp.text.slice(sp.text.indexOf('=') + 1).replace(/\s*\(the real root\)\s*$/, '').trim()];
  const hf = higherForms(equation, unknown);
  if (hf && hf.ok) return hf.text.split(' ; ').map(s => s.slice(s.indexOf('=') + 1).replace(/^\+\s*/, '').trim());
  const lin = solveForLetter(equation, unknown);
  if (lin.ok) return [lin.text.slice(lin.text.indexOf('=') + 1).trim()];
  return null;
}

// The system as a list of solutions, each an object { unknown: expression with letters only }, or null.
function solveChain(equations, unknowns) {
  const sides = equations.map(eq => {
    const parts = String(eq).split('=').map(s => s.trim());
    return parts.length === 2 && parts[0] && parts[1] ? parts : null;
  });
  if (sides.some(s => !s) || unknowns.length !== equations.length) return null;
  if (unknowns.length === 1) {
    const roots = singleWithLetters(equations[0], unknowns[0]);
    return roots ? roots.map(r => ({ [unknowns[0]]: r })) : null;
  }
  for (let i = 0; i < equations.length; i++) {
    for (const u of unknowns) {
      const lin = solveForLetter(equations[i], u);
      if (!lin.ok) continue;
      const [uExpr] = rootsOf(lin.text);
      const restEqs = equations.filter((_, j) => j !== i).map((eq, k) => {
        const j = equations.map((_, t) => t).filter(t => t !== i)[k];
        const [l, r] = sides[j];
        return `${substituteText(l, u, uExpr)} = ${substituteText(r, u, uExpr)}`;
      });
      const restUnknowns = unknowns.filter(w => w !== u);
      const sub = solveChain(restEqs, restUnknowns);
      if (!sub) continue;
      const out = sub.map(sol => {
        const full = {};
        for (const w of restUnknowns) full[w] = sol[w];
        let val = uExpr;
        for (const w of restUnknowns) val = substituteText(val, w, full[w]);
        full[u] = val;
        return full;
      });
      return out;
    }
  }
  return null;
}

// The text for a system's solutions: "x = …, y = …" for each solution, separated by " ; ".
function nonlinearChain(equations, unknowns) {
  const sols = solveChain(equations, unknowns);
  if (!sols) return null;
  const seen = new Set();
  const lines = [];
  for (const s of sols) {
    const line = unknowns.map(u => `${u} = ${simplify(s[u]).ok ? simplify(s[u]).text : s[u]}`).join(', ');
    if (seen.has(line)) continue;
    seen.add(line);
    lines.push(line);
  }
  return { ok: true, text: lines.join(' ; ') };
}

// ---------- cubic and quartic forms with letters that have clean answers ----------
// Splits "lhs = rhs" into its coefficients by the power of the unknown, as texts. Returns null if it is not that simple.
function coefficientsByPower(equation, unknown) {
  const parts = String(equation).split('=').map(s => s.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let tree;
  try { tree = E.parse(`(${parts[0]})-(${parts[1]})`).tree; } catch (error) { return null; }
  const others = variablesIn(tree).filter(n => n !== unknown);
  let p;
  try { p = ratFromAST(tree, [unknown, ...others])[0]; } catch (error) { return null; }
  const byDeg = new Map();
  for (const [k, c] of p.t) {
    const e = k.split(',').map(Number);
    const d = e[0];
    if (!byDeg.has(d)) byDeg.set(d, new Poly(others.length));
    byDeg.get(d).t.set(e.slice(1).join(','), c);
  }
  const text = P => { const t = P.t.size ? showPoly(P, others) : '0'; const s = simplify(t); return s.ok ? s.text : t; };
  return { others, byDeg, text };
}

// a·x^n + b = 0, and x^n + p·x + ... with x factored out, and biquadratics a·x^4 + b·x^2 + c = 0.
function higherForms(equation, unknown) {
  const co = coefficientsByPower(equation, unknown);
  if (!co) return null;
  const degs = [...co.byDeg.keys()].filter(d => co.byDeg.get(d).t.size).sort((a, b) => a - b);
  const wrapT = t => (/^[A-Za-z0-9.]+$/.test(t) ? t : `(${t})`);
  // Only the constant and one power: a·x^n = -b.
  if (degs.length === 2 && degs[0] === 0 && degs[1] >= 2) {
    const n = degs[1];
    const rhs = `-(${co.text(co.byDeg.get(0))})/(${co.text(co.byDeg.get(n))})`;
    const sp = specialForms(`${unknown}^${n} = ${rhs}`, unknown);
    if (sp && sp.ok) return sp;
  }
  // Biquadratic: a·x^4 + b·x^2 + c = 0, solved as a quadratic in y = x^2.
  if (degs.length === 3 && degs[0] === 0 && degs[1] === 2 && degs[2] === 4) {
    const A = co.text(co.byDeg.get(4)), B = co.text(co.byDeg.get(2)), C = co.text(co.byDeg.get(0));
    const q = quadraticWithLetters(`${wrapT(A)}*y^2 + ${wrapT(B)}*y + ${wrapT(C)} = 0`, 'y');
    if (!q) return null;
    const ys = rootsOf(q.text);
    const roots = [];
    for (const yv of ys) {
      const clean = yv.replace(/^\(\s*\+\s*/, '(').replace(/^\+\s*/, '');
      roots.push(`${unknown} = ±sqrt(${clean})`);
    }
    return { ok: true, text: roots.join(' ; ') };
  }
  // x factored out: x·(...) = 0, so x = 0 or the rest is solved.
  if ((!co.byDeg.has(0) || !co.byDeg.get(0).t.size) && degs.length >= 2 && degs[0] >= 0) {
    // The remainder after x is taken out, as text: sum of (coefficient)·x^(power - 1).
    const restTerms = degs.filter(d => d > 0).map(d => `(${co.text(co.byDeg.get(d))})*${unknown}^${d - 1}`);
    const restEq = `${restTerms.join(' + ')} = 0`;
    const sub = singleWithLetters(restEq, unknown);
    if (sub && sub.length) return { ok: true, text: [`${unknown} = 0`, ...sub.map(s => `${unknown} = ${s.replace(/^\+\s*/, '')}`)].join(' ; ') };
  }
  return null;
}

// ---------- general cubic and quartic with letters (Cardano and Ferrari) ----------
// Names for the intermediate quantities: Greek letters that the constants and functions do not use.
const NAME_POOL = ['ψ', 'χ', 'ξ', 'η', 'ρ', 'σ', 'λ', 'μ', 'ν', 'κ', 'θ', 'ι', 'ο', 'β', 'δ', 'ε', 'α', 'ω', 'υ'];
const poolFrom = used => NAME_POOL.filter(n => !used.has(n));

// Cardano for a·x³ + b·x² + c·x + d = 0, with the texts of a, b, c and d. Returns the definitions and the three roots.
function cubicGeneral(A, B, C, D, pool) {
  const take = () => { if (!pool.length) throw new Error('the expression needs more names than are free'); return pool.shift(); };
  const defs = [];
  const def = expr => { const n = take(); defs.push(`${n} = ${expr}`); return n; };
  const pN = def(`(3*(${A})*(${C}) - (${B})^2)/(3*(${A})^2)`);
  const qN = def(`(2*(${B})^3 - 9*(${A})*(${B})*(${C}) + 27*(${A})^2*(${D}))/(27*(${A})^3)`);
  const dN = def(`(${qN}/2)^2 + (${pN}/3)^3`);
  const wN = def(`-${qN}/2 + sqrt(${dN})`);
  const uN = def(`(${wN})^(1/3)`);
  const omegas = ['1', '(-1 + sqrt(-3))/2', '(-1 - sqrt(-3))/2'];
  const roots = omegas.map(w => `-(${B})/(3*(${A})) + (${w})*${uN} - ${pN}/(3*(${w})*${uN})`);
  return { defs, roots };
}

// Ferrari for a·x⁴ + b·x³ + c·x² + d·x + e = 0: depressed quartic, resolvent cubic, then four roots.
function quarticGeneral(A, B, C, D, E, pool) {
  const take = () => { if (!pool.length) throw new Error('the expression needs more names than are free'); return pool.shift(); };
  const defs = [];
  const def = expr => { const n = take(); defs.push(`${n} = ${expr}`); return n; };
  const pN = def(`(8*(${A})*(${C}) - 3*(${B})^2)/(8*(${A})^2)`);
  const qN = def(`((${B})^3 - 4*(${A})*(${B})*(${C}) + 8*(${A})^2*(${D}))/(8*(${A})^3)`);
  const rN = def(`(-3*(${B})^4 + 256*(${A})^3*(${E}) - 64*(${A})^2*(${B})*(${D}) + 16*(${A})*(${B})^2*(${C}))/(256*(${A})^4)`);
  // Resolvent cubic: z³ + 2p·z² + (p² - 4r)·z - q² = 0. Its first root z is used.
  const res = cubicGeneral('1', `2*${pN}`, `${pN}^2 - 4*${rN}`, `-${qN}^2`, pool);
  defs.push(...res.defs);
  const zN = def(res.roots[0]);
  const sN = def(`sqrt(${zN})`);
  const roots = [];
  for (const s1 of [1, -1]) for (const s2 of [1, -1]) {
    const term = `(-2*${pN} - ${zN} - 2*(${s1})*${qN}/${sN})`;
    roots.push(`((${s1})*${sN} + (${s2})*sqrt(${term}))/2 - (${B})/(4*(${A}))`);
  }
  return { defs, roots };
}

// The general cubic or quartic in one letter, with letters as coefficients. Returns text lines, or null.
function generalCubicOrQuartic(equation, unknown) {
  const co = coefficientsByPower(equation, unknown);
  if (!co) return null;
  const degs = [...co.byDeg.keys()].filter(d => co.byDeg.get(d).t.size);
  const top = Math.max(...degs);
  if (top < 3) return null;
  const T = d => (co.byDeg.has(d) && co.byDeg.get(d).t.size ? `(${co.text(co.byDeg.get(d))})` : '0');
  const pool = poolFrom(new Set([...co.others, unknown]));
  if (top === 3) {
    const r = cubicGeneral(T(3), T(2), T(1), T(0), pool);
    return { ok: true, text: [...r.defs, ...r.roots.map((x, i) => `x${i + 1} = ${x}`)].join('\n') };
  }
  if (top >= 5) return { ok: false, error: 'degree 5 and higher have no general formula with radicals. Give the letters values before the | to get numbers, or use a form such as x^5 = a or x^5 + a*x = 0' };
  const r = quarticGeneral(T(4), T(3), T(2), T(1), T(0), pool);
  const pN = r.defs[0].split(' = ')[0], xN = r.defs[2].split(' = ')[0];
  const shift = `(${T(3)})/(4*(${T(4)}))`;
  const special = `Special case, when the odd part χ = 0 (then the quartic is a quadratic in x²): x = ±sqrt((-${pN} + sqrt(${pN}^2 - 4*${xN}))/2) - ${shift} and x = ±sqrt((-${pN} - sqrt(${pN}^2 - 4*${xN}))/2) - ${shift}`;
  return { ok: true, text: [...r.defs, ...r.roots.map((x, i) => `x${i + 1} = ${x}`), special].join('\n') };
}

// The roots of a single equation with letters, as expression texts. Tries the quadratic, special, binomial and general forms.
function solveUnivariate(equation, unknown) {
  const expand = list => list.flatMap(e => {
    const clean = e.replace(/^\+\s*/, '').trim();
    return clean.includes('±') ? [clean.replace('±', '+'), clean.replace('±', '-')] : [clean];
  });
  const s = singleWithLetters(equation, unknown);
  if (s) return expand(s);
  const g = generalCubicOrQuartic(equation, unknown);
  if (g && g.ok) return expand(inlineDefs(g.text));
  return null;
}

// Puts the named intermediate quantities back into the root expressions, so each root is one formula in the letters.
function inlineDefs(text) {
  const defs = new Map();
  const roots = [];
  const inline = t => { let out = t; for (const [n, e] of defs) out = substituteText(out, n, e); return out; };
  for (const line of String(text).split('\n')) {
    const m = /^(\S+) = (.+)$/.exec(line);
    if (!m) continue;
    if (/^x\d+$/.test(m[1])) roots.push(inline(m[2]));
    else defs.set(m[1], inline(m[2]));
  }
  return roots;
}

// Two equations, each quadratic in y: the resultant removes y, and the other unknown's partner comes from a linear combination.
function resultantSystem(equations, unknowns) {
  if (equations.length !== 2 || unknowns.length !== 2) return null;
  const [xv, yv] = unknowns;
  const co1 = coefficientsByPower(equations[0], yv), co2 = coefficientsByPower(equations[1], yv);
  if (!co1 || !co2) return null;
  const deg = co => Math.max(...[...co.byDeg.keys()].filter(d => co.byDeg.get(d).t.size));
  if (deg(co1) !== 2 || deg(co2) !== 2) return null;
  const T = (co, d) => (co.byDeg.has(d) && co.byDeg.get(d).t.size ? `(${co.text(co.byDeg.get(d))})` : '0');
  const [a2, a1, a0] = [T(co1, 2), T(co1, 1), T(co1, 0)];
  const [b2, b1, b0] = [T(co2, 2), T(co2, 1), T(co2, 0)];
  // Resultant of two quadratics in y: (a2·b0 - a0·b2)² - (a2·b1 - a1·b2)(a1·b0 - a0·b1).
  const resText = `(${a2}*${b0} - ${a0}*${b2})^2 - (${a2}*${b1} - ${a1}*${b2})*(${a1}*${b0} - ${a0}*${b1})`;
  const letters = [...new Set([...co1.others, ...co2.others])].filter(n => n !== xv);
  const vars = [xv, ...letters];
  let R;
  try { R = fromAST(E.parse(resText).tree, vars); } catch (error) { return null; }
  const xRoots = solveUnivariate(`${showPoly(R, vars)} = 0`, xv);
  if (!xRoots || !xRoots.length) return null;
  // b2·f - a2·g is linear in y: y = -(b2·a0 - a2·b0)/(b2·a1 - a2·b1).
  const yFormula = `-(${b2}*${a0} - ${a2}*${b0})/(${b2}*${a1} - ${a2}*${b1})`;
  const tidy = t => t.replace(/^\+/, '').replace(/\(\+/g, '(');
  const pairs = xRoots.map(xe => `${xv} = ${tidy(xe)}, ${yv} = ${tidy(substituteText(yFormula, xv, xe))}`);
  return { ok: true, text: pairs.join(' ; ') };
}

module.exports = { resultantSystem, solveUnivariate, inlineDefs, generalCubicOrQuartic, cubicGeneral, quarticGeneral, higherForms, nonlinearChain, symbolicNonlinear, quadraticInequalityWithLetters, specialForms, eigenvectorComplex, linearInequalityWithLetters, quadraticWithLetters, factorPoly, factorWithLetters, symbolicSystem, truthTable, binomialProb, normalCdf, poissonProb, crossProduct, eigenvector, showQ };
