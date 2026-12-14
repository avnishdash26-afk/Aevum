'use strict';
// Decides what a !mathx input means from its first word, and runs it. No Discord code, so it can be tested alone.
//   simplify <expr>                     solve <equation> [for x]        solve <eq1>, <eq2> [for x, y]
//   stats 1, 2, 3                       factor 360                      prime 97
//   totient 36                          divisors 12                     modpow 2, 10, 1000
//   modinv 3, 11                        ncr 10, 3                       npr 5, 2
//   inverse [[..]]  rank [[..]]  eigen [[..]]                          diff x^3 - 2x
//   an inequality such as x^2 - 4 > 0  (solved as intervals)           anything else: the calculator
const E = require('./engine');
const { evaluate } = require('./evaluator');
const { tryExact } = require('./exact');
const { fromAST, variablesIn } = require('./poly');
const { solveEquation } = require('./solver');
const { solveSystem } = require('./system');
const { splitTop } = require('./input');
const M = require('./more');
const qAddSafe = (a, b) => new QQ(a.n * b.d + b.n * a.d, a.d * b.d);
const qMulSafe = (a, b) => new QQ(a.n * b.n, a.d * b.d);
const { identitiesText } = require('./identities');
const { antiderivative, solveForLetter } = require('./calculus');
const { simplify: simplifyPoly } = require('./poly');
const { compileNumeric } = require('./evaluator');
const X = require('./extras');
const { Q: QQ } = require('./exact');

// A whole number, computed exactly (no limit on size). Anything that is not a whole number is refused.
function wholeOf(text) {
  const exact = tryExact(E.parse(text).tree);
  if (!exact || !exact.exact || !/^-?\d+$/.test(exact.text)) throw new Error(`"${text}" must be a whole number`);
  return BigInt(exact.text);
}
function numberOf(text, vars) {
  const r = evaluate(text, vars);
  if (!r.ok) throw new Error(r.error);
  if (!(typeof r.value === 'object' && r.value !== null && 're' in r.value)) throw new Error(`"${text}" must be a number`);
  return r.value.re;
}
const argsOf = (rest, count) => {
  const parts = splitTop(rest, ',').filter(Boolean);
  if (parts.length !== count) throw new Error(`this needs ${count} numbers separated by commas`);
  return parts;
};
const matrixOf = rest => M.matrixFromText(rest, E.parse(rest).tree);
// A matrix of any shape, as rows of exact fractions.
function exactRows(text) {
  const tree = E.parse(text).tree;
  if (tree.t !== 'mat') throw new Error('a matrix is written like [[1, 2], [3, 4]]');
  return tree.rows.map(row => row.map(e => fromAST(e, []).constantValue()));
}

function solveCommand(rest, vars) {
  let body = rest;
  let unknowns = null;
  const forMatch = /\s+for\s+([^]+)$/i.exec(body);
  if (forMatch) {
    unknowns = splitTop(forMatch[1], ',').filter(Boolean);
    body = body.slice(0, forMatch.index).trim();
  }
  const equations = splitTop(body, ',').filter(Boolean);
  if (equations.length > 1 && unknowns) {
    const letters = [...new Set(equations.flatMap(eq => variablesIn(E.parse(`(${eq.split('=')[0]})-(${eq.split('=')[1] || '0'})`).tree)))];
    if (letters.some(l => !unknowns.includes(l) && !(l in vars))) {
      const linear = X.symbolicSystem(equations, unknowns);
      if (linear.ok) return linear;
      // The substitution method is used when it gives plain answers. Otherwise the resultant method is tried.
      const nonlinear = X.nonlinearChain(equations, unknowns);
      if (nonlinear && !nonlinear.text.includes('±')) return nonlinear;
      const resultant = X.resultantSystem(equations, unknowns);
      if (resultant) return resultant;
      return nonlinear || linear;
    }
  }
  if (equations.length > 1) return solveSystem(equations, unknowns);
  const unknown = unknowns && unknowns.length === 1 ? unknowns[0] : 'x';
  // Letters that are not given values stay as letters: the answer is a formula in them.
  const parts = body.split('=');
  if (parts.length === 2) {
    const tree = E.parse(`(${parts[0]})-(${parts[1]})`).tree;
    const letters = variablesIn(tree);
    const others = letters.filter(l => l !== unknown && !(l in vars));
    if (letters.includes(unknown) && others.length) {
      const quad = X.quadraticWithLetters(body, unknown);
      if (quad) return quad;
      const special = X.specialForms(body, unknown);
      if (special) return special;
      const higher = X.higherForms(body, unknown);
      if (higher) return higher;
      const general = X.generalCubicOrQuartic(body, unknown);
      if (general) return general;
      return solveForLetter(body, unknown);
    }
  }
  return solveEquation(body, unknown, vars);
}

// The graph of y = expression over a range. Returns the spec for the bot to draw.
function graphCommand(rest, vars) {
  const m = /^(.*?)\s+(?:from|for\s+t\s+from)\s+(\S+)\s+to\s+(\S+)$/i.exec(rest);
  const body = (m ? m[1] : rest).trim();
  const lo = m ? numberOf(m[2], vars) : null;
  const hi = m ? numberOf(m[3], vars) : null;
  // A curve given as (x(t), y(t)), with t as the variable.
  const pair = /^\(\s*([^,]+?)\s*,\s*([^,]+?)\s*\)$/.exec(body);
  if (pair) {
    const tlo = lo ?? 0, thi = hi ?? 2 * Math.PI;
    compileNumeric(pair[1]); compileNumeric(pair[2]);
    return { ok: true, text: `Curve (${pair[1]}, ${pair[2]}) for t from ${tlo} to ${thi}`, graph: { kind: 'parametric', xExpr: pair[1], yExpr: pair[2], lo: tlo, hi: thi } };
  }
  // A surface z = f(x, y), drawn as a 3D wireframe.
  const surface = /^z\s*=\s*(.+)$/i.exec(body);
  if (surface) {
    const slo = lo ?? -3, shi = hi ?? 3;
    compileNumeric(surface[1]);
    return { ok: true, text: `Surface z = ${surface[1]} for x and y from ${slo} to ${shi}`, graph: { kind: 'surface', expr: surface[1], lo: slo, hi: shi } };
  }
  // An equation in x and y, such as x^2 + y^2 = 4.
  const eq = body.split('=');
  const isImplicit = eq.length === 2 && /y/.test(body) && /x/.test(body) && !/^y\s*=/i.test(body);
  if (isImplicit) {
    const xlo = lo ?? -5, xhi = hi ?? 5;
    compileNumeric(`(${eq[0]})-(${eq[1]})`);
    return { ok: true, text: `Curve ${eq[0].trim()} = ${eq[1].trim()} for x and y from ${xlo} to ${xhi}`, graph: { kind: 'implicit', lhs: eq[0].trim(), rhs: eq[1].trim(), lo: xlo, hi: xhi } };
  }
  const expr = body.replace(/^y\s*=\s*/i, '');
  const flo = lo ?? -10, fhi = hi ?? 10;
  compileNumeric(expr); // refuses a formula that cannot be read
  return { ok: true, text: `Graph of y = ${expr} from ${flo} to ${fhi}`, graph: { kind: 'function', expr, lo: flo, hi: fhi } };
}

// Runs one input. Returns { ok, text } or { ok: false, error }.
function route(body, vars = {}) {
  const text = String(body || '').trim();
  const verb = ((text.match(/^[A-Za-z]+/) || [''])[0]).toLowerCase();
  const rest = text.slice(verb.length).trim();
  try {
    switch (verb) {
      case 'simplify': {
        const rewritten = identitiesText(rest) ?? rest;
        const poly = simplifyPoly(rewritten);
        if (poly.ok) return poly;
        return { ok: true, text: rewritten };
      }
      case 'integrate': case 'integral': case 'antiderivative': {
        return antiderivative(rest.replace(/\s*d[a-zA-Zα-ωΑ-Ω]\s*$/, ''));
      }
      case 'graph': case 'plot': return graphCommand(rest, vars);
      case 'solve': return solveCommand(rest, vars);
      case 'stats': case 'stat':
        return M.stats(splitTop(rest, ',').filter(Boolean).map(t => numberOf(t, vars)));
      case 'factor': {
        if (/[A-Za-zα-ωΑ-Ω]/.test(rest)) {
          const names = variablesIn(E.parse(rest).tree);
          if (names.length >= 2 || (names.length === 1 && names[0] !== 'x' && false)) {
            const unknown = names.includes('x') ? 'x' : names[0];
            const f = X.factorWithLetters(rest, unknown);
            if (f) return f;
          }
          if (names.length === 1) return X.factorPoly(rest);
          if (names.includes('x')) { const f = X.factorWithLetters(rest, 'x'); if (f) return f; }
          return X.factorPoly(rest);
        }
        const n = wholeOf(rest);
        if (n < 2n) return { ok: false, error: 'give a whole number of 2 or more' };
        return { ok: true, text: M.showFactors(M.factorize(n)) };
      }
      case 'prime': return { ok: true, text: M.isPrime(wholeOf(rest)) ? 'prime' : 'not prime' };
      case 'totient': {
        const t = M.totient(wholeOf(rest));
        return t === null ? { ok: false, error: 'this number could not be factored in time' } : { ok: true, text: t.toString() };
      }
      case 'divisors': {
        const d = M.divisors(wholeOf(rest));
        if (d === null) return { ok: false, error: 'this number could not be factored in time' };
        return { ok: true, text: `${d.length} divisors: ${d.map(x => x.toString()).join(', ')}` };
      }
      case 'modpow': {
        const [a, b, m] = argsOf(rest, 3).map(wholeOf);
        if (m <= 0n || b < 0n) return { ok: false, error: 'the modulus must be positive and the power 0 or more' };
        return { ok: true, text: M.powMod(a, b, m).toString() };
      }
      case 'modinv': {
        const [a, m] = argsOf(rest, 2).map(wholeOf);
        if (m <= 0n) return { ok: false, error: 'the modulus must be positive' };
        const inv = M.modInverse(a, m);
        return inv === null ? { ok: false, error: `${a} has no inverse modulo ${m} (they share a factor)` } : { ok: true, text: inv.toString() };
      }
      case 'ncr': case 'npr': {
        const [n, k] = argsOf(rest, 2).map(wholeOf);
        if (k < 0n || n < 0n) return { ok: false, error: 'n and k must be 0 or more' };
        const perm = (() => { let r = 1n; for (let i = 0n; i < k; i++) r *= n - i; return r; })();
        return { ok: true, text: (verb === 'ncr' ? M.binomial(n, k) : perm).toString() };
      }
      case 'inverse': {
        const inv = M.matrixInverse(matrixOf(rest));
        return inv === null ? { ok: true, text: 'no inverse: the determinant is 0' } : { ok: true, text: M.showQM(inv) };
      }
      case 'rank': return { ok: true, text: String(M.matrixRank(matrixOf(rest))) };
      case 'eigen': case 'eigenvalues': {
        const values = M.eigenvalues(matrixOf(rest));
        return { ok: true, text: values.map(M.showComplex).join(', ') };
      }
      case 'diff': case 'derivative': return M.derivative(rest);
      case 'truth': return X.truthTable(rest);
      case 'binomial': {
        const [n, k, p] = argsOf(rest, 3).map(t => numberOf(t, vars));
        const pr = X.binomialProb(n, k, p);
        return pr === null ? { ok: false, error: 'binomial needs whole numbers n and k (k ≤ n) and p from 0 to 1' } : { ok: true, text: M.fmtNum(pr) };
      }
      case 'poisson': {
        const [k, lambda] = argsOf(rest, 2).map(t => numberOf(t, vars));
        const pr = X.poissonProb(k, lambda);
        return pr === null ? { ok: false, error: 'poisson needs a whole number k ≥ 0 and λ ≥ 0' } : { ok: true, text: M.fmtNum(pr) };
      }
      case 'normal': {
        const [x, mu, sigma] = argsOf(rest, 3).map(t => numberOf(t, vars));
        if (!(sigma > 0)) return { ok: false, error: 'the standard deviation must be above 0' };
        return { ok: true, text: `P(X ≤ ${M.fmtNum(x)}) = ${M.fmtNum(X.normalCdf(x, mu, sigma))}` };
      }
      case 'cross': {
        const parts = splitTop(rest, ',').filter(Boolean);
        // Two vectors: "(1,0,0), (0,1,0)". Each vector is one bracketed part, so split at the top level.
        const vecs = splitTop(rest, ',').length === 2 ? splitTop(rest, ',') : null;
        if (!vecs || parts.length !== 2) throw new Error('cross needs two 3D vectors, such as cross (1,0,0), (0,1,0)');
        const comps = vecs.map(t => {
          const r2 = evaluate(t, vars);
          if (!r2.ok || !r2.value || !r2.value.items) throw new Error(`"${t}" is not a vector such as (1, 0, 0)`);
          return r2.value.items.map(c => c.re);
        });
        const c = X.crossProduct(comps[0], comps[1]);
        if (!c) throw new Error('cross needs two 3D vectors');
        return { ok: true, text: `(${c.map(M.fmtNum).join(', ')})` };
      }
      case 'deg': case 'degrees': {
        const val = numberOf(rest, vars);
        return { ok: true, text: `${M.fmtNum(val * 180 / Math.PI)}°` };
      }
      case 'eigenvectors': {
        const A = matrixOf(rest);
        const numeric = A.map(row => row.map(q => Number(q.n) / Number(q.d)));
        const all = M.eigenvalues(A);
        const lines = all.map(z => {
          if (Math.abs(z.im) < 1e-9) {
            const v = X.eigenvector(numeric, z.re);
            return v ? `λ = ${M.showComplex(z)}: (${v.map(M.fmtNum).join(', ')})` : `λ = ${M.showComplex(z)}: no eigenvector found`;
          }
          const v = X.eigenvectorComplex(numeric, new E.C(z.re, z.im));
          return v ? `λ = ${M.showComplex(z)}: (${v.map(c => M.showComplex(c)).join(', ')})` : `λ = ${M.showComplex(z)}: no eigenvector found`;
        });
        return { ok: true, text: lines.join('\n') };
      }
      case 'matsolve': {
        const parts = splitTop(rest, ',').filter(Boolean);
        if (parts.length !== 2) return { ok: false, error: 'matsolve needs two matrices, such as matsolve [[1,2],[3,4]], [[5],[6]]' };
        const A = matrixOf(parts[0]);
        const Bm = exactRows(parts[1]);
        const inv = M.matrixInverse(A);
        if (inv === null) return { ok: false, error: 'the matrix has no inverse, so AX = B cannot be solved this way' };
        const X2 = inv.map(row => Bm[0].map((_, j) => row.reduce((s, q, k) => QQ ? qAddSafe(s, qMulSafe(q, Bm[k][j])) : s, new QQ(0n))));
        return { ok: true, text: M.showQM(X2) };
      }
      default: break;
    }
    // An inequality in one letter, such as x^2 - 4 > 0.
    const topTree = E.parse(text).tree;
    if (topTree.t === 'bin' && ['<', '>', '≤', '≥'].includes(topTree.op) && /<=|>=|≤|≥|<|>/.test(text)) {
      const tree = topTree;
      const names = variablesIn(tree);
      if (names.length === 1) return M.inequality(text);
      if (names.includes('x')) {
        const cases = X.linearInequalityWithLetters(text, 'x') || X.quadraticInequalityWithLetters(text, 'x');
        if (cases) return { ok: true, text: cases };
      }
    }
    const r = evaluate(text, vars);
    return r.ok ? { ok: true, text: r.text } : { ok: false, error: r.error };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

module.exports = { route };
