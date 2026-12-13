const { EmbedBuilder } = require('discord.js');
const config = require('../config');
const { fetchGif } = require('./actionApi');

// Past tense for each action (the action files only hold the present and base forms)
const PAST = {
  bite: 'bit', boop: 'booped', bully: 'bullied', cuddle: 'cuddled', greet: 'greeted',
  handholding: 'held hands with', highfive: 'high-fived', hold: 'held', hug: 'hugged',
  kill: 'killed', kiss: 'kissed', nom: 'nommed', pat: 'patted', poke: 'poked', punch: 'punched',
  slap: 'slapped', snuggle: 'snuggled', stare: 'stared at', tickle: 'tickled', wave: 'waved at'
};

// 10 title shapes x 10 endings = 100 different titles per action
const TITLE_FORMS = [
  (a, t, p, b, s) => `${a} ${p} ${t}! ${s}`,
  (a, t, p, b, s) => `${a} just ${p} ${t}! ${s}`,
  (a, t, p, b, s) => `Look! ${a} ${p} ${t}. ${s}`,
  (a, t, p, b, s) => `${a} couldn't resist and ${b} ${t}! ${s}`,
  (a, t, p, b, s) => `Aww, ${a} ${p} ${t}! ${s}`,
  (a, t, p, b, s) => `${t}, ${a} ${p} you! ${s}`,
  (a, t, p, b, s) => `${a} ${p} ${t} out of nowhere! ${s}`,
  (a, t, p, b, s) => `Plot twist: ${a} ${p} ${t}! ${s}`,
  (a, t, p, b, s) => `${a} went ahead and ${b} ${t}! ${s}`,
  (a, t, p, b, s) => `Someone's feeling it: ${a} ${p} ${t}! ${s}`
];

// Self-mention shapes: the person tagged themselves (a = t = their name)
const SELF_FORMS = [
  (n, b, s) => `You cannot ${b} yourself, ${n}. ${s}`,
  (n, b, s) => `${n}, you can't ${b} yourself! ${s}`,
  (n, b, s) => `Nice try, ${n}. You can't ${b} yourself. ${s}`,
  (n, b, s) => `Lonely, ${n}? I'll ${b} you myself! ${s}`,
  (n, b, s) => `${n}, you're not allowed to ${b} yourself. ${s}`,
  (n, b, s) => `Self-${b} detected, ${n}. Denied. ${s}`,
  (n, b, s) => `${n} tried to ${b} themselves... that's a bit sad. ${s}`,
  (n, b, s) => `${n}, you need someone else to ${b} you. ${s}`,
  (n, b, s) => `Hey ${n}, ask a friend to ${b} you instead. ${s}`,
  (n, b, s) => `Come on, ${n}. Mention a real person to ${b}. ${s}`
];

// 10 endings used by both title and self-mention shapes
const ENDINGS = [
  'Cute!', 'Aww!', 'So sweet!', 'Too cute!', 'Lovely!',
  'Adorable!', 'How wholesome!', 'Precious!', 'Big vibes!', 'Hehe!'
];
const SELF_ENDINGS = [
  'Find a friend!', 'Tag someone else!', 'Better luck next time.', 'Mention a real person!', 'Nice try!',
  'Be serious!', 'Ask a friend.', 'No self-love here!', 'Someone else, please.', 'Try again!'
];

const pick = list => list[Math.floor(Math.random() * list.length)];
const nameOf = (member, user) => (member && member.displayName) || user.username;
const avatarOf = user => user.displayAvatarURL({ size: 64 });

// One embed: a title line with the author's avatar as a small circle at its left, and the GIF below
function baseEmbed(author, title, gifUrl) {
  const embed = new EmbedBuilder()
    .setColor(config.embedColor)
    .setAuthor({ name: title, iconURL: avatarOf(author) });
  if (gifUrl) embed.setImage(gifUrl);
  return embed;
}

async function fetchActionGif(actionConfig) {
  try {
    return await fetchGif(actionConfig.source, actionConfig.endpoint);
  } catch (error) {
    console.error(`❌ Failed to fetch gif for action "${actionConfig.name}":`, error.message);
    return null;
  }
}

async function buildActionEmbed(actionConfig, message) {
  const { name, verbBase } = actionConfig;
  const author = message.author;
  const authorName = nameOf(message.member, author);
  const past = PAST[name] || `${name}ed`;

  // Tagging someone is required
  const target = message.mentions.users.first();
  if (!target) {
    return new EmbedBuilder()
      .setColor(config.embedColor)
      .setDescription(`Mention someone to ${verbBase}, for example \`${config.prefix}${name} @user\`.`);
  }

  // Tagged a bot
  if (target.bot) {
    const gif = await fetchActionGif(actionConfig);
    return baseEmbed(author, `${authorName} tries to ${verbBase} me? I appreciate the thought!`, gif);
  }

  // Tagged themselves
  if (target.id === author.id) {
    const title = pick(SELF_FORMS)(authorName, verbBase, pick(SELF_ENDINGS));
    const gif = await fetchActionGif(actionConfig);
    return baseEmbed(author, title, gif);
  }

  // Tagged someone else
  const targetName = nameOf(message.mentions.members?.first(), target);
  const title = pick(TITLE_FORMS)(authorName, targetName, past, verbBase, pick(ENDINGS));
  const gif = await fetchActionGif(actionConfig);
  return baseEmbed(author, title, gif);
}

function createActionCommand(actionConfig) {
  return {
    name: actionConfig.name,
    aliases: actionConfig.aliases || [],
    async execute(message) {
      const embed = await buildActionEmbed(actionConfig, message);
      await message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    },
  };
}

module.exports = { createActionCommand };
