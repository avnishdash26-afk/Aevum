'use strict';
// Solves one equation for one unknown, by numbers. Real roots are found by scanning and bisection (range -1000 to 1000).
// Complex roots are found by Newton's method from a grid of starting points. Roots are accurate to about 1e-10.
// A root far outside those ranges can be missed; the result says so when nothing is found.
const E = require('./engine');
const { compileNumeric, fmt } = require('./evaluator');
const { polyOfEquation, cauchyBound } = require('./poly');
const { C, R, absC, sub, add, mul, div } = E;

const RANGE = 1000;
const TOL = 1e-10;

function splitEquation(text) {
  const parts = String(text).split('=');
  if (parts.length !== 2) throw new Error('an equation needs exactly one "=", such as x^2 - 4 = 0');
  const [lhs, rhs] = parts.map(p => p.trim());
  if (!lhs || !rhs) throw new Error('both sides of the equation need something');
  return [lhs, rhs];
}

// Returns { ok, roots, text } or { ok: false, error }.
function solveEquation(equation, varName = 'x', vars = {}) {
  let lhs, rhs;
  try {
    [lhs, rhs] = splitEquation(equation);
  } catch (error) {
    return { ok: false, error: error.message };
  }
  let fl, fr;
  try {
    fl = compileNumeric(lhs);
    fr = compileNumeric(rhs);
  } catch (error) {
    return { ok: false, error: error.message };
  }
  const f = x => sub(fl({ ...vars, [varName]: x }), fr({ ...vars, [varName]: x }));
  try {
    const a = f(R(0.37)), b = f(R(-2.9));
    if (absC(sub(a, b)) < 1e-12) return { ok: false, error: `the equation does not depend on ${varName}` };
  } catch (error) {
    return { ok: false, error: error.message };
  }

  const roots = [];
  const addRoot = z => {
    if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) return;
    if (roots.some(r => absC(sub(r, z)) <= 1e-7 * Math.max(1, absC(z)))) return;
    roots.push(z);
  };
  const safe = z => { try { return f(z); } catch (error) { return R(NaN); } };
  const sideOf = (side, z) => { try { return absC(side({ ...vars, [varName]: z })); } catch (error) { return NaN; } };
  const residualOk = z => {
    const scale = 1 + sideOf(fl, z) + sideOf(fr, z);
    return Number.isFinite(scale) && absC(f(z)) <= 1e-9 * scale;
  };

  // Real roots: scan the real line, then bisect each sign change.
  const grid = [];
  for (let k = -RANGE; k <= RANGE; k += 0.5) grid.push(k);
  for (let k = -10; k <= 10; k += 0.01) grid.push(k);
  // Far roots: a logarithmic grid out to 1e12. For a polynomial, the search also goes out to its Cauchy bound,
  // which no root can pass.
  let bound = null;
  try {
    const p = polyOfEquation(E.parse(lhs).tree, E.parse(rhs).tree, varName);
    if (p) bound = cauchyBound(p);
  } catch (error) {
    bound = null;
  }
  const far = Math.min(1e12, Math.max(RANGE, bound || 0) * 1.01);
  for (let k = -6; k <= Math.log10(far); k += 0.005) grid.push(10 ** k, -(10 ** k));
  if (bound && bound > RANGE) {
    for (let k = 1; k <= 2000; k++) grid.push(bound * k / 2000, -bound * k / 2000);
  }
  grid.sort((p, q) => p - q);
  grid.splice(0, grid.length, ...[...new Set(grid)]);
  let prev = null;
  for (const x of grid) {
    const v = safe(R(x));
    if (absC(v) < 1e-13) addRoot(R(x));
    if (prev && prev.v.re * v.re < 0 && Math.abs(prev.v.im) < 1e-9 && Math.abs(v.im) < 1e-9) {
      let lo = prev.x, hi = x, flo = prev.v.re;
      for (let i = 0; i < 200; i++) {
        const mid = (lo + hi) / 2;
        const fm = safe(R(mid)).re;
        if (fm === 0 || (hi - lo) < 1e-15) { lo = hi = mid; break; }
        if (flo * fm < 0) hi = mid; else { lo = mid; flo = fm; }
      }
      addRoot(R((lo + hi) / 2));
    }
    prev = { x, v };
  }

  // Complex roots: Newton's method from a grid of starting points, including the real ones.
  for (let a = -5; a <= 5; a++) {
    for (let b = -5; b <= 5; b++) {
      let z = new C(a + 0.31, b + 0.17);
      try {
        for (let i = 0; i < 120; i++) {
          const fz = safe(z);
          if (!Number.isFinite(fz.re) || !Number.isFinite(fz.im)) break;
          if (absC(fz) < 1e-13) break;
          const h = 1e-7 * Math.max(1, absC(z));
          const d = div(sub(safe(add(z, R(h))), safe(sub(z, R(h)))), R(2 * h));
          const step = div(fz, d);
          z = sub(z, step);
          if (absC(step) < 1e-15 * Math.max(1, absC(z))) break;
          if (absC(z) > 1e6) break;
        }
        if (residualOk(z) && absC(z) <= 1e4) addRoot(z);
      } catch (error) {
        // This starting point led nowhere (for example a division by zero): try the next one.
      }
    }
  }

  // Clean up: a tiny imaginary part is zero, and a tiny real part is zero.
  const clean = roots.map(z => new C(Math.abs(z.re) < TOL ? 0 : z.re, Math.abs(z.im) < TOL ? 0 : z.im));
  clean.sort((p, q) => (Math.abs(p.im) < TOL ? 0 : 1) - (Math.abs(q.im) < TOL ? 0 : 1) || p.re - q.re || p.im - q.im);
  if (!clean.length) return { ok: true, roots: [], text: `no ${varName} found` };
  const shown = clean.slice(0, 10).map(z => `${varName} = ${showRoot(z)}`);
  const more = clean.length - shown.length;
  const text = shown.join(', ') + (more > 0 ? `, and ${more} more` : '');
  return { ok: true, roots: clean, text };
}

// A root written as a person would: 2, -1.5, i, -i, 2 + i, 1 - 3i.
function showRoot(z) {
  const num = x => fmt(R(x));
  if (Math.abs(z.im) < TOL) return num(z.re);
  const im = Math.abs(z.im) === 1 ? '' : num(Math.abs(z.im));
  if (Math.abs(z.re) < TOL) return `${z.im < 0 ? '-' : ''}${im}i`;
  return `${num(z.re)} ${z.im < 0 ? '-' : '+'} ${im}i`;
}

module.exports = { solveEquation };
