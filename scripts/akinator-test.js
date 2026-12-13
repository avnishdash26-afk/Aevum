'use strict';
// Runs the AI guessing test on your own Groq key.
// Usage: node scripts/akinator-test.js [count] [delayMs]
//   count   how many entries to test (default 50; the full test is 3000)
//   delayMs pause between questions, to stay under Groq rate limits (default 1500)
require('dotenv').config();
const { CHARACTERS } = require('../utils/akinatorData');
const { chooseTurn } = require('../commands/fun/akinator');
const { groqJson } = require('../utils/groqClient');

const count = parseInt(process.argv[2] || '50', 10);
const delayMs = parseInt(process.argv[3] || '1500', 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LIMIT = 30;

// The simulated player answers as the hidden entry, with a short answer
async function playerAnswer(name, kind, question) {
  try {
    const reply = await groqJson([
      { role: 'system', content: `You are thinking of "${name}", a ${kind}. Answer the yes/no question about it truthfully. Reply JSON only: {"answer":"yes"|"probably"|"dontknow"|"probably not"|"no"}.` },
      { role: 'user', content: question }
    ]);
    return ['yes', 'probably', 'dontknow', 'probably not', 'no'].includes(reply.answer) ? reply.answer : 'dontknow';
  } catch (error) {
    return 'dontknow';
  }
}

(async () => {
  const entries = CHARACTERS.slice(0, count);
  let correct = 0, total = 0;
  const byKind = {};
  for (const [name, kind] of entries) {
    const category = kind;
    const history = [];
    const guessed = [];
    let result = 'gave up';
    for (let turn = 0; turn < LIMIT; turn++) {
      const t = await chooseTurn(category, history, guessed);
      if (t.kind === 'guess') {
        result = t.name.toLowerCase() === name.toLowerCase() ? 'correct' : 'wrong';
        break;
      }
      const a = await playerAnswer(name, kind, t.question);
      history.push({ q: t.question, a });
      await sleep(delayMs);
    }
    total++;
    byKind[kind] = byKind[kind] || { correct: 0, total: 0 };
    byKind[kind].total++;
    if (result === 'correct') { correct++; byKind[kind].correct++; }
    console.log(`${result.padEnd(9)} ${kind.padEnd(10)} ${name}`);
  }
  console.log(`\nAccuracy: ${correct}/${total} = ${(100 * correct / total).toFixed(1)}%`);
  for (const [k, v] of Object.entries(byKind)) console.log(`${k}: ${v.correct}/${v.total}`);
})();
