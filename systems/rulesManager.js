const fs = require('fs');
const path = require('path');
const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');

const DATA_PATH = path.join(__dirname, '..', 'database', 'rulesSettings.json');

function loadData() {
  try {
    if (!fs.existsSync(DATA_PATH)) {
      fs.writeFileSync(DATA_PATH, '{}');
      return {};
    }
    const raw = fs.readFileSync(DATA_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (error) {
    console.error('❌ Failed to load rulesSettings.json:', error);
    return {};
  }
}

function saveData(data) {
  try {
    fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('❌ Failed to save rulesSettings.json:', error);
  }
}

function ensureGuild(data, guildId) {
  if (!data[guildId]) {
    data[guildId] = { rules: [], rulesChannelId: null, verifiedRoleId: null, lastUpdatedAt: null };
  }
  return data[guildId];
}

function getGuildRules(guildId) {
  const data = loadData();
  return data[guildId] || { rules: [], rulesChannelId: null, verifiedRoleId: null, lastUpdatedAt: null };
}

function setRules(guildId, rulesArray) {
  const data = loadData();
  const guildData = ensureGuild(data, guildId);
  guildData.rules = rulesArray;
  guildData.lastUpdatedAt = Date.now();
  saveData(data);
}

function addRule(guildId, text) {
  const data = loadData();
  const guildData = ensureGuild(data, guildId);
  guildData.rules.push(text);
  guildData.lastUpdatedAt = Date.now();
  saveData(data);
  return guildData.rules.length;
}

function removeRule(guildId, index) {
  const data = loadData();
  const guildData = ensureGuild(data, guildId);
  if (index < 0 || index >= guildData.rules.length) return false;
  guildData.rules.splice(index, 1);
  guildData.lastUpdatedAt = Date.now();
  saveData(data);
  return true;
}

function editRule(guildId, index, text) {
  const data = loadData();
  const guildData = ensureGuild(data, guildId);
  if (index < 0 || index >= guildData.rules.length) return false;
  guildData.rules[index] = text;
  guildData.lastUpdatedAt = Date.now();
  saveData(data);
  return true;
}

function setRulesChannel(guildId, channelId) {
  const data = loadData();
  const guildData = ensureGuild(data, guildId);
  guildData.rulesChannelId = channelId;
  saveData(data);
}

function setVerifiedRole(guildId, roleId) {
  const data = loadData();
  const guildData = ensureGuild(data, guildId);
  guildData.verifiedRoleId = roleId;
  saveData(data);
}

// Builds the rules display container. Includes an Accept button only if
// a verified role is configured for this guild.
function buildRulesContainer(guild) {
  const guildData = getGuildRules(guild.id);

  const rulesText = guildData.rules.length > 0
    ? guildData.rules.map((rule, i) => `**${i + 1}.** ${rule}`).join('\n')
    : 'No rules have been set up yet.';

  const updatedText = guildData.lastUpdatedAt
    ? `Last updated: <t:${Math.floor(guildData.lastUpdatedAt / 1000)}:R>`
    : 'Not yet configured';

  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`- **${guild.name} — Rules**\n\n${rulesText}`)
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# ${updatedText}`)
    );

  if (guildData.verifiedRoleId) {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('rules_accept')
          .setLabel('I Agree')
          .setStyle(ButtonStyle.Success)
      )
    );
  }

  return container;
}

module.exports = {
  getGuildRules,
  setRules,
  addRule,
  removeRule,
  editRule,
  setRulesChannel,
  setVerifiedRole,
  buildRulesContainer,
};
