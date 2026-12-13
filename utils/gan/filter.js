'use strict';
// Decides what happens to a message: allow it, flag it for review, or block it.
// The thresholds are starting values. They are tuned after testing, and kept in one place.
const { normalize } = require('./normalize');
const { RULES } = require('./filter-rules');

const THRESHOLDS = { flag: 40, block: 70 };
const MAX_SCORE = 100;

// Runs every rule on all three versions of the text. Each rule counts once.
function analyze(text, thresholds = THRESHOLDS) {
  const views = normalize(text);
  const matched = [];
  for (const rule of RULES) {
    if ([views.plain, views.squeezed, views.words].some(v => rule.test(v))) {
      matched.push({ id: rule.id, label: rule.label, weight: rule.weight });
    }
  }
  const score = Math.min(MAX_SCORE, matched.reduce((sum, m) => sum + m.weight, 0));
  let decision = 'allow';
  if (score >= thresholds.block) decision = 'block';
  else if (score >= thresholds.flag) decision = 'flag';
  return { decision, score, reasons: matched, normalized: views.plain };
}

module.exports = { analyze, THRESHOLDS };
