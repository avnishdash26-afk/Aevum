'use strict';
// Small maths commands: each one is a short name for a route in the mathx engine.
//   !sq 5  !sqrt 16  !cube 3  !cbrt 27  !sin 30  !sin 1 rad  !percent 25 of 80  !gcd 12 18
// Trig commands take degrees unless "rad" is written at the end.
const { route } = require('./router');

const COOLDOWN_MS = 2000;
const lastUse = new Map();

const need = (args, usage) => {
  const x = args.join(' ').trim();
  if (!x) throw new Error(`Usage: ${usage}`);
  return x;
};
const pair = (args, usage) => {
  const parts = args.join(' ').split(/[\s,]+/).filter(Boolean);
  if (parts.length !== 2) throw new Error(`Usage: ${usage}`);
  return parts;
};
const trig = fn => (args, usage) => {
  const rad = args.length > 1 && args[args.length - 1].toLowerCase() === 'rad';
  const x = need(rad ? args.slice(0, -1) : args, usage);
  return rad ? `${fn}(${x})` : `${fn}((${x})°)`;
};

// The table: name, aliases, usage, what it does, and the formula built from the input.
const QUICK = {
  sq: { aliases: ['square'], usage: '!sq <number>', description: 'The square of a number.', build: (a, u) => `(${need(a, u)})^2` },
  sqrt: { aliases: ['squareroot', 'sqroot'], usage: '!sqrt <number>', description: 'The square root of a number.', build: (a, u) => `sqrt(${need(a, u)})` },
  cube: { aliases: ['cubed'], usage: '!cube <number>', description: 'The cube of a number.', build: (a, u) => `(${need(a, u)})^3` },
  cbrt: { aliases: ['cuberoot'], usage: '!cbrt <number>', description: 'The cube root of a number.', build: (a, u) => `cbrt(${need(a, u)})` },
  root: { aliases: ['nthroot'], usage: '!root <n> <number>', description: 'The n-th root of a number.', build: (a, u) => { const [n, x] = pair(a, u); return `(${x})^(1/(${n}))`; } },
  pow: { aliases: ['power'], usage: '!pow <base> <exponent>', description: 'A number raised to a power.', build: (a, u) => { const [b, e] = pair(a, u); return `(${b})^(${e})`; } },
  abs: { aliases: ['absolute'], usage: '!abs <number>', description: 'The absolute value of a number.', build: (a, u) => `abs(${need(a, u)})` },
  fact: { aliases: ['factorial'], usage: '!fact <whole number>', description: 'The factorial of a whole number.', build: (a, u) => `(${need(a, u)})!` },
  log: { aliases: ['log10'], usage: '!log <number>', description: 'The base-10 logarithm.', build: (a, u) => `log(${need(a, u)})` },
  ln: { aliases: ['naturallog'], usage: '!ln <number>', description: 'The natural logarithm.', build: (a, u) => `ln(${need(a, u)})` },
  exp: { aliases: ['eto'], usage: '!exp <number>', description: 'e raised to a number.', build: (a, u) => `exp(${need(a, u)})` },
  sin: { aliases: [], usage: '!sin <degrees> [rad]', description: 'The sine. Degrees, unless "rad" is written at the end.', build: trig('sin') },
  cos: { aliases: [], usage: '!cos <degrees> [rad]', description: 'The cosine. Degrees, unless "rad" is written at the end.', build: trig('cos') },
  tan: { aliases: [], usage: '!tan <degrees> [rad]', description: 'The tangent. Degrees, unless "rad" is written at the end.', build: trig('tan') },
  asin: { aliases: ['arcsin'], usage: '!asin <number>', description: 'The inverse sine, in radians.', build: (a, u) => `arcsin(${need(a, u)})` },
  acos: { aliases: ['arccos'], usage: '!acos <number>', description: 'The inverse cosine, in radians.', build: (a, u) => `arccos(${need(a, u)})` },
  atan: { aliases: ['arctan'], usage: '!atan <number>', description: 'The inverse tangent, in radians.', build: (a, u) => `arctan(${need(a, u)})` },
  deg: { aliases: ['todeg'], usage: '!deg <radians>', description: 'Converts radians to degrees.', build: (a, u) => `(${need(a, u)})*180/pi` },
  rad: { aliases: ['torad'], usage: '!rad <degrees>', description: 'Converts degrees to radians.', build: (a, u) => `(${need(a, u)})*pi/180` },
  gcd: { aliases: [], usage: '!gcd <a> <b>', description: 'The greatest common divisor of two whole numbers.', build: (a, u) => { const [x, y] = pair(a, u); return `gcd(${x}, ${y})`; } },
  lcm: { aliases: [], usage: '!lcm <a> <b>', description: 'The least common multiple of two whole numbers.', build: (a, u) => { const [x, y] = pair(a, u); return `lcm(${x}, ${y})`; } },
  mod: { aliases: ['modulo'], usage: '!mod <a> <b>', description: 'The remainder of a divided by b.', build: (a, u) => { const [x, y] = pair(a, u); return `mod(${x}, ${y})`; } },
  prime: { aliases: ['isprime'], usage: '!prime <whole number>', description: 'Whether a whole number is prime.', build: (a, u) => `prime ${need(a, u)}` },
  factor: { aliases: ['factors', 'primefactors'], usage: '!factor <whole number>', description: 'The prime factors of a whole number.', build: (a, u) => `factor ${need(a, u)}` },
  divisors: { aliases: ['divisor'], usage: '!divisors <whole number>', description: 'All divisors of a whole number.', build: (a, u) => `divisors ${need(a, u)}` },
  totient: { aliases: ['phi'], usage: '!totient <whole number>', description: 'Euler’s totient of a whole number.', build: (a, u) => `totient ${need(a, u)}` },
  ncr: { aliases: ['combination'], usage: '!ncr <n> <k>', description: 'Combinations: n choose k.', build: (a, u) => { const [n, k] = pair(a, u); return `ncr ${n}, ${k}`; } },
  npr: { aliases: ['permutation'], usage: '!npr <n> <k>', description: 'Permutations: n take k.', build: (a, u) => { const [n, k] = pair(a, u); return `npr ${n}, ${k}`; } },
  percent: { aliases: ['pct'], usage: '!percent <p> of <n>', description: 'p percent of n.', build: (a, u) => {
    const text = need(a, u);
    const m = /^(\S+)\s+of\s+(.+)$/i.exec(text);
    if (!m) throw new Error(`Usage: ${u}`);
    return `(${m[1]})/100*(${m[2]})`;
  } },
  floor: { aliases: [], usage: '!floor <number>', description: 'Rounds down.', build: (a, u) => `floor(${need(a, u)})` },
  ceil: { aliases: ['ceiling'], usage: '!ceil <number>', description: 'Rounds up.', build: (a, u) => `ceil(${need(a, u)})` },
  round: { aliases: [], usage: '!round <number>', description: 'Rounds to the nearest whole number.', build: (a, u) => `round(${need(a, u)})` },
  stats: { aliases: ['stat', 'average'], usage: '!stats <numbers>', description: 'Mean, median, mode and spread of a list of numbers.', build: (a, u) => `stats ${need(a, u).split(/[\s,]+/).filter(Boolean).join(',')}` }
};

// Runs one small command: builds the formula, runs it through the engine, and replies with the answer.
async function runQuick(message, args, name) {
  const spec = QUICK[name];
  const userId = message.author.id;
  const wait = (lastUse.get(userId) || 0) + COOLDOWN_MS - Date.now();
  if (wait > 0) return message.reply({ content: `Please wait ${Math.ceil(wait / 1000)} second(s).`, allowedMentions: { parse: [] } });
  lastUse.set(userId, Date.now());
  let formula;
  try {
    formula = spec.build(args, spec.usage);
  } catch (error) {
    return message.reply({ content: error.message, allowedMentions: { parse: [] } });
  }
  const r = route(formula, {});
  const shown = args.join(' ');
  const answer = r.ok ? r.text : `could not work this out: ${r.error}`;
  return message.reply({ content: `\`!${name} ${shown}\` → **${answer}**`, allowedMentions: { parse: [] } });
}

// The command object for one entry of the table, in the shape the bot's loader expects.
function quickCommand(name) {
  const spec = QUICK[name];
  return {
    name,
    aliases: spec.aliases,
    category: 'Math',
    description: spec.description,
    usage: spec.usage,
    async execute(message, args) {
      return runQuick(message, args, name);
    }
  };
}

module.exports = { QUICK, quickCommand, runQuick };
