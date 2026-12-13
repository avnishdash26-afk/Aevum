const { PermissionsBitField, MessageFlags } = require('discord.js');
const {
  setRules,
  addRule,
  removeRule,
  editRule,
  setRulesChannel,
  setVerifiedRole,
  buildRulesContainer,
} = require('../../systems/rulesManager');

function hasManageGuild(message) {
  return message.member.permissions.has(PermissionsBitField.Flags.ManageGuild);
}

function extractRoleId(token) {
  if (!token) return null;
  const mentionMatch = token.match(/^<@&(\d+)>$/);
  if (mentionMatch) return mentionMatch[1];
  if (/^\d{15,20}$/.test(token)) return token;
  return null;
}

function extractChannelId(token) {
  if (!token) return null;
  const mentionMatch = token.match(/^<#(\d+)>$/);
  if (mentionMatch) return mentionMatch[1];
  if (/^\d{15,20}$/.test(token)) return token;
  return null;
}

module.exports = {
  name: 'rules',
  aliases: [],
  async execute(message, args) {
    const sub = args[0]?.toLowerCase();

    // ==================================
    // Admin subcommands
    // ==================================
    if (['setup', 'add', 'remove', 'edit', 'channel', 'verifiedrole'].includes(sub)) {
      if (!hasManageGuild(message)) {
        await message.reply('You need the **Manage Server** permission to configure rules.');
        return;
      }

      if (sub === 'setup') {
        const text = args.slice(1).join(' ');
        if (!text) {
          await message.reply('Usage: `!rules setup <rule 1> | <rule 2> | <rule 3> ...` (separate rules with `|`)');
          return;
        }
        const rulesArray = text.split('|').map(r => r.trim()).filter(Boolean);
        setRules(message.guild.id, rulesArray);
        await message.reply(`✅ Set **${rulesArray.length}** rule(s).`);
        return;
      }

      if (sub === 'add') {
        const text = args.slice(1).join(' ');
        if (!text) {
          await message.reply('Usage: `!rules add <rule text>`');
          return;
        }
        const count = addRule(message.guild.id, text);
        await message.reply(`✅ Added rule #${count}.`);
        return;
      }

      if (sub === 'remove') {
        const index = parseInt(args[1], 10) - 1;
        if (isNaN(index)) {
          await message.reply('Usage: `!rules remove <rule number>`');
          return;
        }
        const success = removeRule(message.guild.id, index);
        await message.reply(success ? '✅ Rule removed.' : '❌ No rule with that number.');
        return;
      }

      if (sub === 'edit') {
        const index = parseInt(args[1], 10) - 1;
        const text = args.slice(2).join(' ');
        if (isNaN(index) || !text) {
          await message.reply('Usage: `!rules edit <rule number> <new text>`');
          return;
        }
        const success = editRule(message.guild.id, index, text);
        await message.reply(success ? '✅ Rule updated.' : '❌ No rule with that number.');
        return;
      }

      if (sub === 'channel') {
        const channelId = extractChannelId(args[1]);
        if (!channelId) {
          await message.reply('Usage: `!rules channel <#channel>`');
          return;
        }
        setRulesChannel(message.guild.id, channelId);
        await message.reply(`✅ Rules channel set to <#${channelId}>.`);
        return;
      }

      if (sub === 'verifiedrole') {
        const roleId = extractRoleId(args[1]);
        if (!roleId) {
          await message.reply('Usage: `!rules verifiedrole <@role>`');
          return;
        }
        setVerifiedRole(message.guild.id, roleId);
        await message.reply(`✅ Verified role set to <@&${roleId}>. The "I Agree" button will now appear on the rules display.`);
        return;
      }
    }

    // ==================================
    // Plain display
    // ==================================
    const container = buildRulesContainer(message.guild);
    await message.reply({ components: [container], flags: MessageFlags.IsComponentsV2 });
  },
};
