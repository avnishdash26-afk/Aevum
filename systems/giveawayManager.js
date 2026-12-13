const fs = require('fs');
const path = require('path');
const { getUserMessageCount } = require('./activityTracker');

const DATA_PATH = path.join(__dirname, '..', 'database', 'giveaways.json');

function loadData() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      fs.writeFileSync(DATA_PATH, '{}');
      return {};
    }
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load giveaways.json:', error);
    return {};
  }
}

function saveData(data) {
  try {
    fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save giveaways.json:', error);
  }
}

function createGiveaway(giveaway) {
  const data = loadData();
  data[giveaway.messageId] = giveaway;
  saveData(data);
}

function getGiveaway(messageId) {
  const data = loadData();
  return data[messageId] || null;
}

function updateGiveaway(messageId, updates) {
  const data = loadData();
  if (!data[messageId]) return null;
  Object.assign(data[messageId], updates);
  saveData(data);
  return data[messageId];
}

function getExpiredGiveaways() {
  const data = loadData();
  const now = Date.now();
  return Object.values(data).filter(g => !g.ended && g.endsAt <= now);
}

// ==================================
// Requirements framework
// ==================================
// requirement.type: 'role' | 'messages' | 'boost' | 'accountAge' | 'serverJoinAge'
function meetsRequirements(member, giveaway) {
  if (giveaway.bypassRoleId && member.roles.cache.has(giveaway.bypassRoleId)) {
    return { passed: true };
  }

  if (!giveaway.requirements || giveaway.requirements.length === 0) {
    return { passed: true };
  }

  for (const req of giveaway.requirements) {
    if (req.type === 'role') {
      if (!member.roles.cache.has(req.roleId)) {
        return { passed: false, reason: `You need the <@&${req.roleId}> role to enter.` };
      }
    } else if (req.type === 'messages') {
      const count = getUserMessageCount(member.guild.id, member.id);
      if (count < req.value) {
        return { passed: false, reason: `You need at least ${req.value} tracked messages to enter (you have ${count}).` };
      }
    } else if (req.type === 'boost') {
      if (!member.premiumSinceTimestamp) {
        return { passed: false, reason: 'You need to be boosting this server to enter.' };
      }
    } else if (req.type === 'accountAge') {
      const ageDays = (Date.now() - member.user.createdTimestamp) / 86400000;
      if (ageDays < req.days) {
        return { passed: false, reason: `Your account must be at least ${req.days} days old to enter.` };
      }
    } else if (req.type === 'serverJoinAge') {
      const ageDays = member.joinedTimestamp ? (Date.now() - member.joinedTimestamp) / 86400000 : 0;
      if (ageDays < req.days) {
        return { passed: false, reason: `You must have been in this server for at least ${req.days} days to enter.` };
      }
    }
  }

  return { passed: true };
}

// ==================================
// Entry toggling
// ==================================
function toggleEntry(messageId, userId) {
  const data = loadData();
  const giveaway = data[messageId];
  if (!giveaway) return null;

  const index = giveaway.entries.indexOf(userId);
  if (index === -1) {
    giveaway.entries.push(userId);
    saveData(data);
    return { entered: true, entryCount: giveaway.entries.length };
  } else {
    giveaway.entries.splice(index, 1);
    saveData(data);
    return { entered: false, entryCount: giveaway.entries.length };
  }
}

// ==================================
// Winner selection — boosters get 2x entry weight
// ==================================
async function pickWinners(giveaway, guild) {
  const pool = [];

  for (const userId of giveaway.entries) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) continue;
    const weight = member.premiumSinceTimestamp ? 2 : 1;
    for (let i = 0; i < weight; i++) pool.push(userId);
  }

  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const winners = [];
  for (const id of pool) {
    if (winners.length >= giveaway.winnerCount) break;
    if (!winners.includes(id)) winners.push(id);
  }

  return winners;
}

async function endGiveaway(giveaway, client) {
  const guild = client.guilds.cache.get(giveaway.guildId);
  if (!guild) return;

  const channel = guild.channels.cache.get(giveaway.channelId);
  if (!channel) return;

  const winners = await pickWinners(giveaway, guild);

  updateGiveaway(giveaway.messageId, { ended: true, winners });

  const winnerText = winners.length > 0
    ? winners.map(id => `<@${id}>`).join(', ')
    : 'No valid entries — no winner could be selected.';

  try {
    const message = await channel.messages.fetch(giveaway.messageId);
    const { ContainerBuilder, TextDisplayBuilder, SeparatorBuilder } = require('discord.js');

    const endedContainer = new ContainerBuilder()
      .setAccentColor(0x808080)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `- 🎉 **${giveaway.prize}** (Ended)\n` +
          `> Winner(s): ${winnerText}`
        )
      );

    await message.edit({ components: [endedContainer] });
  } catch (error) {
    console.error(`❌ Failed to edit ended giveaway message ${giveaway.messageId}:`, error.message);
  }

  if (winners.length > 0) {
    await channel.send(`🎉 Congratulations ${winnerText}! You won **${giveaway.prize}**!`).catch(() => {});
  }

  for (const winnerId of winners) {
    const member = await guild.members.fetch(winnerId).catch(() => null);
    if (!member) continue;

    if (giveaway.winnerRoleId) {
      await member.roles.add(giveaway.winnerRoleId).catch(() => {});
    }

    await member.send(`🎉 You won **${giveaway.prize}** in **${guild.name}**!`).catch(() => {
      // DMs closed — silently ignore
    });
  }
}

module.exports = {
  createGiveaway,
  getGiveaway,
  updateGiveaway,
  getExpiredGiveaways,
  meetsRequirements,
  toggleEntry,
  pickWinners,
  endGiveaway,
};
