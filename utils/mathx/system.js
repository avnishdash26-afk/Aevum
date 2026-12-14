'use strict';
// Solves systems of equations. Linear systems are solved exactly, with fractions. Other systems are solved by numbers
// (Newton's method from a grid of starting points), so their answers are accurate to about 1e-9.
const E = require('./engine');
const { compileNumeric, fmt } = require('./evaluator');
const { Q, fromAST, variablesIn, NotPoly, showPoly } = require('./poly');
const { C, R, absC, add, sub, mul, div } = E;

const keyOf = e => e.join(',');
const showFrac = q => {
  if (q.d === 1n) return q.n.toString();
  return `${q.n}/${q.d} ≈ ${fmt(R(Number(q.n) / Number(q.d)))}`;
};

// Gaussian elimination on rows [a1 ... an | b], exact. Returns the text for the answer.
function linearSolve(polys, names) {
  const n = names.length;
  const rows = polys.map(p => {
    const row = [];
    for (let j = 0; j < n; j++) {
      const e = new Array(n).fill(0);
      e[j] = 1;
      row.push(p.t.get(keyOf(e)) || new Q(0n));
    }
    const c = p.constantValue();
    row.push(new Q(-c.n, c.d));
    return row;
  });
  const qDiv = (a, b) => new Q(a.n * b.d, a.d * b.n);
  const qAdd = (a, b) => new Q(a.n * b.d + b.n * a.d, a.d * b.d);
  const qMul = (a, b) => new Q(a.n * b.n, a.d * b.d);
  const qNeg = a => new Q(-a.n, a.d);
  let r = 0;
  const pivots = [];
  for (let col = 0; col < n && r < rows.length; col++) {
    const piv = rows.findIndex((row, i) => i >= r && row[col].n !== 0n);
    if (piv < 0) continue;
    [rows[r], rows[piv]] = [rows[piv], rows[r]];
    const pv = rows[r][col];
    rows[r] = rows[r].map(x => qDiv(x, pv));
    for (let i = 0; i < rows.length; i++) {
      if (i === r || rows[i][col].n === 0n) continue;
      const f = rows[i][col];
      rows[i] = rows[i].map((x, k) => qAdd(x, qNeg(qMul(f, rows[r][k]))));
    }
    pivots.push(col);
    r++;
  }
  for (let i = r; i < rows.length; i++) {
    if (rows[i][n].n !== 0n) return 'no solution: the equations contradict each other';
  }
  if (pivots.length < n) {
    const free = names.filter((_, j) => !pivots.includes(j));
    return `infinitely many solutions (free: ${free.join(', ')})`;
  }
  return names.map((name, j) => `${name} = ${showFrac(rows[pivots.indexOf(j)][n])}`).join(', ');
}

// Solves a square complex system A x = b. Returns null if A is singular.
function solveComplex(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (absC(M[r][c]) > absC(M[p][c])) p = r;
    if (absC(M[p][c]) < 1e-300) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = div(M[r][c], M[c][c]);
      for (let k = c; k <= n; k++) M[r][k] = sub(M[r][k], mul(f, M[c][k]));
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s = sub(s, mul(M[r][k], x[k]));
    x[r] = div(s, M[r][r]);
  }
  return x;
}

// Newton's method for a system that is not linear. Returns the distinct solutions found.
function numericSolve(sides, names) {
  const n = names.length;
  const sideFns = sides.map(([l, r]) => [compileNumeric(l), compileNumeric(r)]);
  const envOf = v => Object.fromEntries(names.map((name, j) => [name, v[j]]));
  const F = v => {
    const env = envOf(v);
    return sideFns.map(([fl, fr]) => sub(fl(env), fr(env)));
  };
  const scaleOf = v => 1 + v.reduce((s, x) => Math.max(s, absC(x)), 0);
  const solutions = [];
  const grid = [-3, -1, 0, 1, 3];
  const starts = [[]];
  for (let j = 0; j < n; j++) {
    const next = [];
    for (const s of starts) for (const g of grid) next.push([...s, R(g)]);
    starts.splice(0, starts.length, ...next);
  }
  for (const start of starts) {
    let v = start.slice();
    try {
      for (let it = 0; it < 80; it++) {
        const f = F(v);
        if (f.every(z => absC(z) < 1e-13)) break;
        const J = f.map(() => new Array(n));
        for (let j = 0; j < n; j++) {
          const h = 1e-7 * Math.max(1, absC(v[j]));
          const up = v.slice(); up[j] = add(v[j], R(h));
          const down = v.slice(); down[j] = sub(v[j], R(h));
          const fu = F(up), fd = F(down);
          for (let i = 0; i < f.length; i++) J[i][j] = div(sub(fu[i], fd[i]), R(2 * h));
        }
        const step = solveComplex(J, f.map(z => mul(R(-1), z)));
        if (!step) break;
        v = v.map((x, j) => add(x, step[j]));
        if (v.some(x => !Number.isFinite(x.re) || !Number.isFinite(x.im) || absC(x) > 1e8)) break;
      }
      const f = F(v);
      const ok = f.every(z => absC(z) <= 1e-9 * scaleOf(v));
      if (ok && !solutions.some(s => s.every((x, j) => absC(sub(x, v[j])) <= 1e-7 * scaleOf(v)))) solutions.push(v);
    } catch (error) {
      // this start did not lead to a solution
    }
  }
  if (!solutions.length) return 'no solution found by numbers (the system may have none, or its solutions may lie far away)';
  const show = s => names.map((name, j) => {
    const z = s[j];
    const re = Math.abs(z.re) < 1e-9 ? 0 : z.re, im = Math.abs(z.im) < 1e-9 ? 0 : z.im;
    return `${name} = ${fmt(new C(re, im))}`;
  }).join(', ');
  const shown = solutions.slice(0, 10).map(show);
  const more = solutions.length - shown.length;
  return shown.join(' ; ') + (more > 0 ? ` ; and ${more} more` : '');
}

// Solves equations written as "lhs = rhs". Returns { ok, text } or { ok: false, error }.
function solveSystem(equations, unknownsOverride = null) {
  let sides;
  try {
    sides = equations.map(eq => {
      const parts = String(eq).split('=').map(s => s.trim());
      if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error(`"${eq}" is not an equation with one =`);
      return parts;
    });
  } catch (error) {
    return { ok: false, error: error.message };
  }
  let trees;
  try {
    trees = sides.map(([l, r]) => [E.parse(l).tree, E.parse(r).tree]);
  } catch (error) {
    return { ok: false, error: error.message };
  }
  const names = unknownsOverride || [...new Set(trees.flatMap(([l, r]) => [...variablesIn(l), ...variablesIn(r)]))];
  if (!names.length) return { ok: false, error: 'the equations have no unknowns' };
  let polys = null;
  try {
    polys = trees.map(([l, r]) => fromAST(l, names).sub(fromAST(r, names)));
  } catch (error) {
    if (!(error instanceof NotPoly || error instanceof E.MathError)) return { ok: false, error: error.message };
    polys = null;
  }
  try {
    if (polys && polys.every(p => p.totalDegree() <= 1)) return { ok: true, text: linearSolve(polys, names) };
    return { ok: true, text: numericSolve(sides, names) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

module.exports = { solveSystem };
