'use strict';
// Reads the input of !mathx: values before a | and the formula after it. No Discord code, so it can be tested alone.
const NAME = /^[A-Za-zα-ωΑ-Ω]+$/;

// Splits on a separator that is not inside brackets, so values such as (1, 2) stay together.
function splitTop(text, sep) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of text) {
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map(part => part.trim());
}

// "x=2, y=3 | formula" gives { given: [{ name, valueText }], body: "formula" }.
// A | with no name=value before it is part of the formula (for example |x|), so nothing is given.
function parseInput(raw) {
  const bar = raw.indexOf('|');
  if (bar < 0 || !raw.slice(0, bar).includes('=')) return { given: [], body: raw };
  const given = splitTop(raw.slice(0, bar), ',').map(pair => {
    const parts = pair.split('=').map(p => p.trim());
    if (parts.length !== 2 || !NAME.test(parts[0]) || !parts[1]) {
      throw new Error(`"${pair}" is not a value. Write values like x=2, y=3 before the |.`);
    }
    return { name: parts[0], valueText: parts[1] };
  });
  return { given, body: raw.slice(bar + 1).trim() };
}

module.exports = { parseInput, splitTop };
