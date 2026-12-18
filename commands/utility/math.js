const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');

const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { evaluate } = require('../../utils/mathParser');

const V2 = MessageFlags.IsComponentsV2;
const CODE = String.fromCharCode(96);
const CROSS = '<:cross:1561217960436179055>';
const LEARN_CHANNEL = 'learning-centre';
const PER_PAGE = 10;

// ==================================
// TOPICS (Discord allows at most 25 select options)
// ==================================
const TOPICS = [
  ['Squares', 'squares', '1 to 1000 · 10 pages'],
  ['Cubes', 'cubes', '1 to 1000 · 10 pages'],
  ['Fourth powers', 'fourthpow', '1 to 1000 · 10 pages'],
  ['Fifth powers', 'fifthpow', '1 to 1000 · 10 pages'],
  ['Square roots', 'sqrt', '1 to 1000 · 10 pages'],
  ['Cube roots', 'cbrt', '1 to 1000 · 10 pages'],
  ['Fourth roots', 'fourthroot', '1 to 1000 · 10 pages'],
  ['Fifth roots', 'fifthroot', '1 to 1000 · 10 pages'],
  ['Arithmetic & powers', 'arithmetic', 'Operators, powers, factorials'],
  ['Algebra', 'algebra', 'Absolute value, ±, brackets, roots'],
  ['Fractions', 'fractions', 'Fraction symbols and values'],
  ['Trigonometry', 'trig', 'sin, cos, tan, cot, sec, csc'],
  ['Inverse trigonometry', 'inverseTrig', 'asin, acos, atan, acot, asec, acsc'],
  ['Logarithms', 'logs', 'log (base 10) and ln'],
  ['Constants & roots', 'constants', 'pi, e, infinity and root symbols'],
  ['Comparisons', 'comparisons', '=, ≠, <, >, ≤, ≥, ≈'],
  ['Sets', 'sets', 'Membership, union, intersection'],
  ['Logic', 'logic', 'AND, OR, NOT, IMPLIES, IFF'],
  ['Derivatives', 'derivatives', 'Symbolic differentiation'],
  ['Integrals', 'integrals', 'Supported basic integrals'],
  ['Limits', 'limits', 'Numerical limits'],
  ['Summation', 'summation', 'Sigma notation and sums'],
  ['Statistics', 'statistics', 'mean, median, mode, spread'],
  ['Probability', 'probability', 'Defining and combining events'],
  ['Symbols guide', 'symbols', 'Every supported maths symbol']
];

// One emoji per topic, taken from utils/emojis.js.
const TOPIC_EMOJI = {
  squares: EMOJIS.square,
  cubes: EMOJIS.cubecraft,
  fourthpow: EMOJIS.fourth,
  fifthpow: EMOJIS.fifth,
  sqrt: EMOJIS.squareRoot,
  cbrt: EMOJIS.thirdRoot,
  fourthroot: EMOJIS.math4thRoot,
  fifthroot: EMOJIS.fifthRoot,
  arithmetic: EMOJIS.power,
  algebra: EMOJIS.algebra,
  fractions: EMOJIS.legionFraction,
  trig: EMOJIS.trigonometry,
  inverseTrig: EMOJIS.inverseTrigonometry,
  logs: EMOJIS.logarithm,
  constants: EMOJIS.constantsPie,
  comparisons: EMOJIS.comparison,
  sets: EMOJIS.maths,
  logic: EMOJIS.logics,
  derivatives: EMOJIS.derivatives,
  integrals: EMOJIS.integrals,
  limits: EMOJIS.limits,
  summation: EMOJIS.summation,
  statistics: EMOJIS.statistics,
  probability: EMOJIS.probability,
  symbols: EMOJIS.guide
};

// Turns "<a:name:id>" or "<:name:id>" into the object a select option needs
function parseEmoji(text) {
  const m = String(text || '').match(/^<(a?):([^:]+):(\d+)>$/);
  return m ? { animated: m[1] === 'a', name: m[2], id: m[3] } : null;
}

// Exponent and root topics: 1 to 1000, 10 pages of 100 values
const GRID = {
  squares: { kind: 'pow', n: 2, sym: '²', label: 'Squares' },
  cubes: { kind: 'pow', n: 3, sym: '³', label: 'Cubes' },
  fourthpow: { kind: 'pow', n: 4, sym: '⁴', label: 'Fourth powers' },
  fifthpow: { kind: 'pow', n: 5, sym: '⁵', label: 'Fifth powers' },
  sqrt: { kind: 'root', n: 2, sym: '√', label: 'Square roots' },
  cbrt: { kind: 'root', n: 3, sym: '∛', label: 'Cube roots' },
  fourthroot: { kind: 'root', n: 4, sym: '∜', label: 'Fourth roots' },
  fifthroot: { kind: 'root', n: 5, sym: '⁵√', label: 'Fifth roots' }
};

// ==================================
// VALUE FORMATTING
// ==================================
function num(v) {
  if (typeof v !== 'number') return String(v);
  if (!Number.isFinite(v) || Math.abs(v) > 1e12) return 'undefined';
  if (Math.abs(v) < 1e-9) return '0';
  if (Number.isInteger(v)) return v.toLocaleString('en-US');
  return v.toFixed(6).replace(/\.?0+$/, '');
}

function show(result) {
  if (result.type === 'boolean') return result.value ? 'True' : 'False';
  if (result.type === 'set' || result.type === 'symbolic') return String(result.value);
  if (result.type === 'assignment') return `${result.name} = ${result.value}`;
  if (result.type === 'dual') return result.values.map(num).join(' or ');
  return num(result.value);
}

// Every example value comes from the real parser, so the guide cannot disagree with it
function ev(expr) {
  try {
    return show(evaluate(expr, LEARN_CHANNEL));
  } catch {
    return '—';
  }
}

const line = (expr, note = '') =>
  `• ${CODE}${expr}${CODE} → ${ev(expr)}${note ? `  *${note}*` : ''}`;

// ==================================
// GRID TOPICS (1 to 1000)
// ==================================
function gridValue(spec, n) {
  if (spec.kind === 'pow') {
    let value = 1;
    for (let i = 0; i < spec.n; i++) value *= n;
    return `${CODE}${n}${spec.sym} = ${value.toLocaleString('en-US')}${CODE}`;
  }

  const root = Math.pow(n, 1 / spec.n);
  const text = Number.isInteger(root)
    ? String(root)
    : root.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  return `${CODE}${spec.sym}${n} ≈ ${text}${CODE}`;
}

// Cubes and higher powers are too wide for two columns on a phone,
// so they show one value per row. Squares and roots keep two columns.
const ONE_PER_ROW = spec => spec.kind === 'pow' && spec.n >= 3;

// One page = 100 values = five groups of 20
function gridGroups(spec, page) {
  const start = page * 100 + 1;
  const groups = [];

  for (let g = 0; g < 5; g++) {
    const groupStart = start + g * 20;

    if (ONE_PER_ROW(spec)) {
      const rows = [`**${groupStart}–${groupStart + 19}**`];

      for (let i = 0; i < 20; i++) {
        rows.push(gridValue(spec, groupStart + i));
      }

      groups.push(rows.join('\n'));
      continue;
    }

    const mid = groupStart + 9;
    const end = groupStart + 19;
    const rows = [`**${groupStart}–${mid}**  │  **${mid + 1}–${end}**`];

    for (let i = 0; i < 10; i++) {
      rows.push(`${gridValue(spec, groupStart + i)}  │  ${gridValue(spec, mid + 1 + i)}`);
    }

    groups.push(rows.join('\n'));
  }

  return groups;
}

// ==================================
// LIST TOPICS (each returns { intro, items })
// ==================================
const trigRow = angle =>
  `• **${angle}°**  sin ${ev(`sin(${angle})`)} · cos ${ev(`cos(${angle})`)} · tan ${ev(`tan(${angle})`)} · ` +
  `cot ${ev(`cot(${angle})`)} · sec ${ev(`sec(${angle})`)} · csc ${ev(`csc(${angle})`)}`;

const LIST = {
  arithmetic: () => ({
    intro: 'Operators, powers and factorials. Use a `!math` expression to try any of these yourself.',
    items: [
      line('8 + 2'), line('8 - 2'), line('8 * 2'), line('8 / 2'),
      line('8 × 2'), line('8 ÷ 2'), line('(2 + 3) * 4'), line('20 upon 5'),
      line('20 over 5'), line('20 per 5'), line('4 plus 3'), line('10 minus 4'),
      line('3 times 5'), line('1/2 of 20'), line('50%'), line('-5 + 8'),
      line('2^3'), line('2³'), line('2^-2'), line('-2^2'),
      line('2^3^2', 'right to left'), line('5!'), line('0!'), line('10!'),
      line('square root of 25'), line('cube root of 27'), line('√16 + 2^3'), line('√(9+16)')
    ]
  }),

  algebra: () => ({
    intro: 'Absolute value, plus-minus results, brackets and roots. Assign variables with `x = 5`, then use `x^2`.',
    items: [
      line('|-5|'), line('|3 - 8|'), line('5±2', 'both answers'), line('5∓2', 'both answers'),
      line('(10 - 4) / 2'), line('((2+3)*4)/5'), line('2 * (3 + 4)'), line('1000 / 8'),
      line('√(64)'), line('∛(8*27)'), line('∜(16*16)'), line('-2^2 + 10')
    ]
  }),

  fractions: () => ({
    intro: 'Fraction symbols are converted to decimals before the calculation.',
    items: [
      line('¼'), line('½'), line('¾'), line('⅐'), line('⅑'), line('⅒'),
      line('⅓'), line('⅔'), line('⅕'), line('⅖'), line('⅗'), line('⅘'),
      line('⅙'), line('⅚'), line('⅛'), line('⅜'), line('⅝'), line('⅞'),
      line('¾ + ⅖'), line('⅓ of 30')
    ]
  }),

  trig: () => ({
    intro: 'Trigonometry uses degrees. Values are shown rounded; ~undefined means the value is unbounded at that angle.',
    items: [0, 30, 45, 60, 90, 120, 135, 150, 180, 270, 360].map(trigRow)
  }),

  inverseTrig: () => ({
    intro: 'Inverse functions return an angle in degrees.',
    items: [
      line('asin(0)'), line('asin(0.5)'), line('asin(1)'), line('asin(0.8660254)'),
      line('acos(1)'), line('acos(0.5)'), line('acos(0)'), line('acos(0.8660254)'),
      line('atan(0)'), line('atan(1)'), line('atan(1.7320508)'), line('atan(0.5773503)'),
      line('acot(1)'), line('asec(2)'), line('acsc(2)'), line('acsc(1)')
    ]
  }),

  logs: () => ({
    intro: '`log` is base 10 and `ln` is the natural log. Inputs must be positive.',
    items: [
      line('log(1)'), line('log(10)'), line('log(100)'), line('log(1000)'),
      line('log(0.1)'), line('log(50)'), line('log(2)'), line('ln(1)'),
      line('ln(e)'), line('ln(10)'), line('ln(2)'), line('ln(100)')
    ]
  }),

  constants: () => ({
    intro: 'Constants and root symbols. `pi` and `π` are the same; `e` is Euler’s number.',
    items: [
      line('pi'), line('π'), line('e'), line('e^2'),
      line('pi * 2'), line('pi / 2'), line('pi * 5^2', 'area of a circle, radius 5'), line('pi * 2^2'),
      line('√2'), line('∛2'), line('∜2'), line('∞')
    ]
  }),

  comparisons: () => ({
    intro: 'Comparisons return True or False.',
    items: [
      line('5 > 3'), line('5 < 3'), line('5 >= 5'), line('4 <= 5'),
      line('4 != 5'), line('3 = 3'), line('3 ≠ 3'), line('2 ≈ 2'),
      line('10 ≥ 11'), line('0 ≤ 0')
    ]
  }),

  sets: () => ({
    intro: 'Set literals use braces. Results are shown as sets or True/False.',
    items: [
      line('{1,2,3} ∪ {3,4,5}'), line('{1,2,3} ∩ {3,4,5}'), line('3 ∈ {1,2,3}'), line('4 ∉ {1,2,3}'),
      line('{1,2} ⊆ {1,2,3}'), line('{1,2} ⊂ {1,2,3}'), line('{1,2,3} ⊃ {1,2}'), line('{1,2,3} ⊇ {1,2}'),
      line('∅'), line('{4,5}')
    ]
  }),

  logic: () => ({
    intro: 'Words and symbols both work: AND/∧, OR/∨, NOT/¬, IMPLIES/⇒, IFF/⇔.',
    items: [
      line('true AND false'), line('true OR false'), line('NOT true'), line('true IMPLIES false'),
      line('true IFF true'), line('true ∧ true'), line('false ∨ true'), line('¬false'),
      line('5 > 3 ∧ 10 > 5'), line('5 > 3 ∨ 2 > 10')
    ]
  }),

  derivatives: () => ({
    intro: 'Symbolic derivatives with respect to x.',
    items: [
      line('d/dx(x^2)'), line('d/dx(x^3)'), line('derivative(x^3, x)'), line('d/dx(x^3 + 3*x)'),
      line('∂/∂x(x^2)'), line('derivative(sin(x), x)')
    ]
  }),

  integrals: () => ({
    intro: 'Built-in integration supports a basic table of terms. Constants of integration are shown as + C.',
    items: [
      line('∫ x^2 dx'), line('∫ 2*x dx'), line('∫ sin(x) dx'), line('∫ cos(x) dx'),
      line('∫ 1/x dx'), line('∫ 5 dx'), line('integral(x^2, x)')
    ]
  }),

  limits: () => ({
    intro: 'Limits are estimated numerically near the target point.',
    items: [
      line('lim x→2 x^2'), line('lim x→3 (x^2 + 1)'), line('lim x→∞ 1/x'), line('lim x→0 (x^2)')
    ]
  }),

  summation: () => ({
    intro: 'Sigma notation and sum(...) forms. The range is limited to 100,000 terms.',
    items: [
      line('Σ(i=1,5) i'), line('Σ(i=1,4) i^2'), line('Σ(i=1,10) i^3'),
      line('sum(i,1,10,i)'), line('sum(i,1,5,i^2)')
    ]
  }),

  statistics: () => ({
    intro: 'Statistical functions on a list of numbers.',
    items: [
      line('mean(1,2,3)'), line('median(4,5,6)'), line('mode(1,1,2,3)'), line('variance(1,2,3)'),
      line('stdev(1,2,3,4,5)'), line('count(2,4,6)'), line('min(2,4,6)'), line('max(2,4,6)'),
      line('range(2,4,6)')
    ]
  }),

  probability: () => ({
    intro: 'Define an event with `!math P(A)=0.5`, then evaluate it with `!math P(A)`.',
    items: [
      '• Define `P(A)=0.5`, then `P(A)` → 0.5',
      '• Define `P(B)=0.4`, then `P(A∩B)` → 0.2 *(assumes independence)*',
      '• `P(A∪B)` = P(A) + P(B) − P(A∩B)',
      '• `P(A|B)` needs `P(A∩B)` defined first, because it cannot be assumed',
      '• Probabilities must be between 0 and 1'
    ]
  }),

  symbols: () => ({
    intro: 'Every symbol the calculator understands.',
    items: [
      `• ${CODE}+ − × ÷ / *${CODE} arithmetic`,
      `• ${CODE}^ ! %${CODE} power, factorial, percent`,
      `• ${CODE}√ ∛ ∜ ⁵√${CODE} square, cube, fourth and fifth roots`,
      `• ${CODE}² ³ ⁴ ⁵${CODE} superscript powers`,
      `• ${CODE}π pi e ∞${CODE} constants`,
      `• ${CODE}± ∓${CODE} plus-minus results`,
      `• ${CODE}= ≠ < > ≤ ≥ ≈${CODE} comparisons`,
      `• ${CODE}∈ ∉ ⊂ ⊆ ⊃ ⊇ ∪ ∩ ∅${CODE} sets`,
      `• ${CODE}∧ ∨ ¬ ⇒ ⇔${CODE} logic`,
      `• ${CODE}Σ ∑ ∫ ∂ lim${CODE} calculus and sums`,
      `• ${CODE}| |${CODE} absolute value`
    ]
  })
};

function itemsOf(key) {
  return LIST[key] ? LIST[key]().items : [];
}

function pagesOf(key) {
  if (GRID[key]) return 10;
  return Math.max(1, Math.ceil(itemsOf(key).length / PER_PAGE));
}

// ==================================
// COMPONENTS
// ==================================
function panel(text, color = config.embedColor) {
  return new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
}

function selectRow(selected) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('math-study-topic')
      .setPlaceholder('Choose a maths topic to study…')
      .addOptions(
        TOPICS.map(topic => {
          const emoji = parseEmoji(TOPIC_EMOJI[topic[1]]);
          return {
            label: topic[0],
            value: topic[1],
            description: topic[2],
            default: topic[1] === selected,
            ...(emoji ? { emoji } : {})
          };
        })
      )
  );
}

function navRow(page, total) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('math-study-prev')
      .setLabel('Previous')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 0),

    new ButtonBuilder()
      .setCustomId('math-study-page')
      .setLabel(`Page ${page + 1} / ${total}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),

    new ButtonBuilder()
      .setCustomId('math-study-next')
      .setLabel('Next')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(page >= total - 1)
  );
}

function studyContainer(key, page) {
  const topic = TOPICS.find(item => item[1] === key) || TOPICS[0];
  const total = pagesOf(topic[1]);
  page = Math.max(0, Math.min(page, total - 1));

  const box = new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## ${EMOJIS.naruhodo} **Maths Learning Centre**\n` +
        `### **${topic[0]}**\n` +
        `-# Page ${page + 1} of ${total}`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder());

  if (GRID[topic[1]]) {
    const groups = gridGroups(GRID[topic[1]], page);

    groups.forEach((group, index) => {
      box.addTextDisplayComponents(new TextDisplayBuilder().setContent(group));

      if (index < groups.length - 1) {
        box.addSeparatorComponents(new SeparatorBuilder());
      }
    });
  } else {
    const data = LIST[topic[1]]();
    const items = data.items.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);

    box.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**${data.intro}**\n\n` + items.join('\n')
      )
    );
  }

  box
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(selectRow(topic[1]));

  if (total > 1) {
    box.addActionRowComponents(navRow(page, total));
  }

  return box;
}

function homeContainer() {
  return new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## ${EMOJIS.naruhodo} **Math Calculator & Learning Centre**\n` +
        `-# Calculate an expression or choose a topic below to study.`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**Usage**\n` +
        `> ${CODE}!math 2 + 2${CODE}\n` +
        `> ${CODE}!math √16 + 2^3${CODE}\n` +
        `> ${CODE}!math x = 5${CODE} then ${CODE}!math x^2${CODE}\n\n` +
        `**Topics**\n` +
        `> Squares to fifth powers and roots (1 to 1000), arithmetic, algebra, fractions, ` +
        `trigonometry, logarithms, sets, logic, calculus, statistics, probability and symbols.`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(selectRow(''));
}

function sendError(message) {
  return message.reply({
    components: [
      panel(
        `${CROSS} Invalid expression.\n\n` +
        `-# Need help with maths? Use ${CODE}!math${CODE} to explore mathematical concepts and examples.`,
        0xED4245
      )
    ],
    flags: V2,
    allowedMentions: { parse: [] }
  });
}

function fmt(result) {
  if (result.type === 'assignment') {
    return `${EMOJIS.tick} Set **${result.name}** = ${CODE}${result.value}${CODE}`;
  }

  if (result.type === 'symbolic') {
    return `${CODE}${result.value}${CODE}`;
  }

  if (result.type === 'boolean') {
    return result.value ? `${EMOJIS.tick} True` : `${CROSS} False`;
  }

  if (result.type === 'set') {
    return `${CODE}${result.value}${CODE}`;
  }

  if (result.type === 'dual') {
    const values = result.values.map(value =>
      Number.isInteger(value) ? value : +value.toFixed(6)
    );

    return `${CODE}${values[0]}${CODE} or ${CODE}${values[1]}${CODE}`;
  }

  if (result.type === 'number') {
    const value = result.value;

    if (!Number.isFinite(value)) {
      return value > 0 ? '∞' : value < 0 ? '-∞' : 'Undefined';
    }

    const formatted = Number.isInteger(value)
      ? value.toString()
      : value.toFixed(6).replace(/\.?0+$/, '');

    return (
      `${CODE}${formatted}${CODE}` +
      (result.approximate ? ' *(approximation)*' : '') +
      (result.note ? `\n-# ${EMOJIS.warn} ${result.note}` : '')
    );
  }

  return String(result);
}

module.exports = {
  name: 'math',
  aliases: ['calc'],

  async execute(message, args) {
    const expression = args.join(' ').trim();

    // Bare !math opens the Learning Centre.
    if (!expression) {
      const sent = await message.reply({
        components: [homeContainer()],
        flags: V2,
        allowedMentions: { parse: [] }
      });

      let activeTopic = 'squares';
      let activePage = 0;

      const collector = sent.createMessageComponentCollector({
        time: 10 * 60 * 1000
      });

      collector.on('collect', async interaction => {
        try {
          if (
            interaction.customId === 'math-study-topic' &&
            interaction.isStringSelectMenu()
          ) {
            activeTopic = interaction.values[0];
            activePage = 0;

            await interaction.update({
              components: [studyContainer(activeTopic, activePage)],
              flags: V2,
              allowedMentions: { parse: [] }
            });
          } else if (
            interaction.isButton() &&
            ['math-study-prev', 'math-study-next'].includes(interaction.customId)
          ) {
            activePage += interaction.customId === 'math-study-next' ? 1 : -1;

            activePage = Math.max(
              0,
              Math.min(activePage, pagesOf(activeTopic) - 1)
            );

            await interaction.update({
              components: [studyContainer(activeTopic, activePage)],
              flags: V2,
              allowedMentions: { parse: [] }
            });
          } else {
            await interaction.deferUpdate();
          }
        } catch {
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
              content: 'This maths menu could not be updated. Run !math again.',
              ephemeral: true
            }).catch(() => {});
          }
        }
      });

      return sent;
    }

    let result;

    try {
      result = evaluate(expression, message.channel.id);
    } catch {
      return sendError(message);
    }

    const formatted = fmt(result);
    const isAssignment = result.type === 'assignment';

    const container = new ContainerBuilder()
      .setAccentColor(config.embedColor)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- ${EMOJIS.naruhodo} **Math Calculator**\n` +
          `**Expression**\n> ${CODE}${expression}${CODE}`
        )
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `**${isAssignment ? 'Variable Saved' : 'Answer'}**\n> ${formatted}`
        )
      );

    return message.reply({
      components: [container],
      flags: V2,
      allowedMentions: { parse: [] }
    });
  }
};
