const { Client, GatewayIntentBits, Collection, MessageFlags, Partials, PermissionsBitField, ContainerBuilder, TextDisplayBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');
const cron = require('node-cron');
const { getVoiceConnections } = require('@discordjs/voice');
const config = require('./config');
const { getPrefix } = require('./utils/prefixStore');
const noprefixStore = require('./utils/noprefixStore');
const bypassStore = require('./utils/bypassStore');
const snipeStore = require('./utils/snipeStore');
const editSnipeStore = require('./utils/editSnipeStore');
const disabledStore = require('./utils/disabledStore');
const EMOJIS = require('./utils/emojis');
const { handleMentions, handleReturn } = require('./systems/afkManager');
const { recordSessionOnShutdown } = require('./systems/uptimeTracker');
const { recordMessage } = require('./systems/activityTracker');
const { handleMessageCount } = require('./systems/messageCommands');
const { getGiveaway, meetsRequirements, toggleEntry, getExpiredGiveaways, endGiveaway } = require('./systems/giveawayManager');
const { isAiMessage, handleChainReply } = require('./systems/aiChatTracker');
const { getAiReplyEnabled } = require('./systems/aiReplySettings');
const { getGuildRules, buildRulesContainer } = require('./systems/rulesManager');
const premiumManager = require('./systems/premiumManager');
const { handleInteraction: handlePremiumInteraction } = require('./systems/premiumInteractions');
const { startGan } = require('./systems/gan');
const { startWorldchat } = require('./systems/worldchat');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences,
  ],
  partials: [Partials.Channel],
  allowedMentions: { parse: [] },
});

client.commands = new Collection();

// ========================================
// LOAD COMMANDS (category folders under /commands)
// ========================================
const commandsPath = path.join(__dirname, 'commands');

if (fs.existsSync(commandsPath)) {
  const commandFolders = fs.readdirSync(commandsPath);

  for (const folder of commandFolders) {
    const folderPath = path.join(commandsPath, folder);
    if (!fs.statSync(folderPath).isDirectory()) continue;

    const commandFiles = fs.readdirSync(folderPath).filter(file => file.endsWith('.js'));

    for (const file of commandFiles) {
      const filePath = path.join(folderPath, file);

      try {
        const command = require(filePath);

        if (!command.name || typeof command.execute !== 'function') {
          console.log(`⚠️ Invalid command: ${filePath}`);
          continue;
        }

        client.commands.set(command.name.toLowerCase(), command);

        if (command.aliases && Array.isArray(command.aliases)) {
          for (const alias of command.aliases) {
            client.commands.set(alias.toLowerCase(), command);
          }
        }

        console.log(`✅ Loaded command: ${command.name}`);
      } catch (error) {
        console.error(`❌ Failed to load command: ${filePath}`);
        console.error(error);
      }
    }
  }
}

// Premium interactions are handled separately so existing giveaway/rules interactions remain intact.
client.on('interactionCreate', async interaction => {
  try {
    await handlePremiumInteraction(interaction, client);
  } catch (error) {
    console.error('[Premium] Interaction handler failed:', error);
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: 'This Premium interaction could not be completed. Please try again.', ephemeral: true }).catch(() => {});
    }
  }
});

// ========================================
// GLOBAL BUTTON HANDLER (giveaway entries + rules accept — long-lived, can't use a per-message collector)
// ========================================
client.on('interactionCreate', async interaction => {
  if (!interaction.isButton()) return;

  if (interaction.customId === 'giveaway_enter') {
    const giveaway = getGiveaway(interaction.message.id);
    if (!giveaway || giveaway.ended) {
      await interaction.reply({ content: 'This giveaway has ended.', ephemeral: true });
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) {
      await interaction.reply({ content: 'Could not verify your membership in this server.', ephemeral: true });
      return;
    }

    const check = meetsRequirements(member, giveaway);
    if (!check.passed) {
      await interaction.reply({ content: `❌ ${check.reason}`, ephemeral: true });
      return;
    }

    const result = toggleEntry(giveaway.messageId, interaction.user.id);
    await interaction.reply({
      content: result.entered ? '🎉 You entered the giveaway!' : '↩️ You left the giveaway.',
      ephemeral: true,
    });
    return;
  }

  if (interaction.customId === 'rules_accept') {
    const guildData = getGuildRules(interaction.guild.id);

    if (!guildData.verifiedRoleId) {
      await interaction.reply({ content: 'No verified role is configured.', ephemeral: true });
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) {
      await interaction.reply({ content: 'Could not verify your membership in this server.', ephemeral: true });
      return;
    }

    if (member.roles.cache.has(guildData.verifiedRoleId)) {
      await interaction.reply({ content: 'You already have the verified role.', ephemeral: true });
      return;
    }

    await member.roles.add(guildData.verifiedRoleId).catch(() => {});
    await interaction.reply({ content: '✅ Thanks for agreeing to the rules! Role granted.', ephemeral: true });
    return;
  }
});

// Premium lifecycle hooks are intentionally narrow and do not replace existing listeners.
client.on('guildMemberRemove', member => {
  premiumManager.handleMemberRemove(client, member).catch(error => {
    console.error('[Premium] Member-removal reconciliation failed:', error);
  });
});

client.on('guildDelete', guild => {
  premiumManager.handleGuildDelete(guild).catch(error => {
    console.error('[Premium] Guild-leave cleanup failed:', error);
  });
});

// ========================================
// DM RULES TO NEW MEMBERS ON JOIN
// ========================================
client.on('guildMemberAdd', async member => {
  try {
    const guildData = getGuildRules(member.guild.id);
    if (guildData.rules.length === 0) return;

    const container = buildRulesContainer(member.guild);
    await member.send({ components: [container], flags: MessageFlags.IsComponentsV2 }).catch(() => {
      // DMs closed — silently ignore
    });
  } catch (error) {
    console.error('❌ Failed to DM rules to new member:', error);
  }
});

// ========================================
// GIVEAWAY EXPIRY CHECK (every 30 seconds)
// ========================================
cron.schedule('*/30 * * * * *', async () => {
  const expired = getExpiredGiveaways();
  for (const giveaway of expired) {
    try {
      await endGiveaway(giveaway, client);
    } catch (error) {
      console.error(`❌ Failed to end giveaway ${giveaway.messageId}:`, error.message);
    }
  }
});

// ========================================
// GLOBAL SAFETY NETS — one uncaught error should never freeze the whole bot
// ========================================
client.on('error', error => {
  console.error('❌ Discord client error:', error);
});

process.on('unhandledRejection', reason => {
  console.error('❌ Unhandled promise rejection:', reason);
});

process.on('uncaughtException', error => {
  console.error('❌ Uncaught exception:', error);
});

// ========================================
// BOT READY
// ========================================
client.once('ready', () => {
  console.log(`🤖 Logged in as ${client.user.tag}`);
  console.log(`📦 Commands loaded: ${client.commands.size}`);
  const npeCommand = client.commands.get('npe');
  npeCommand?.startWatcher?.(client);
});

client.once('ready', async () => {
  try {
    await premiumManager.startup(client);
    console.log('[Premium] JSON store loaded and lifecycle reconciliation started.');
  } catch (error) {
    console.error('[Premium] Startup failed:', error);
  }
});

// ========================================
// MESSAGE HANDLER
// ========================================
// Saves deleted messages for !snipe (bot messages and uncached messages are skipped)
client.on('messageDelete', async message => {
  try {
    const deletedBy = await snipeStore.findDeleter(message);
    snipeStore.record(message, deletedBy);
  } catch (error) {
    console.error('❌ Snipe store failed:', error);
  }
});

// Saves message edits for !editsnipe (bot messages and edits without the old text are skipped)
client.on('messageUpdate', async (oldMessage, newMessage) => {
  try {
    if (newMessage.partial) await newMessage.fetch().catch(() => null);
    if (!newMessage.partial) editSnipeStore.record(oldMessage, newMessage);
  } catch (error) {
    console.error('❌ Edit snipe store failed:', error);
  }
});

client.on('messageCreate', async message => {
  if (message.author.bot) return;
  if (!message.guild) {
    try {
      await premiumManager.handleOwnerApprovalReply(message, client);
    } catch (error) {
      console.error('[Premium] Owner approval reply handler failed:', error);
    }
    return;
  }

  try {
    await handleMessageCount(message);
  } catch (error) {
    console.error('❌ ACTIVITY TRACKER ERROR:', error);
  }

  try {
    await handleMentions(message);

    const isAfkCommand =
      message.content.toLowerCase().startsWith(`${config.prefix}afk`) ||
      message.content.toLowerCase().startsWith(`${config.prefix}away`);

    if (!isAfkCommand) {
      await handleReturn(message);
    }
  } catch (error) {
    console.error('❌ AFK SYSTEM ERROR:', error);
  }

  // AI reply-chain continuation — someone replying to a previous !ai response
  try {
    if (
      message.reference?.messageId &&
      isAiMessage(message.reference.messageId) &&
      getAiReplyEnabled(message.guild.id)
    ) {
      await handleChainReply(message);
      return; // don't also try to parse this as a command
    }
  } catch (error) {
    console.error('❌ AI CHAIN REPLY ERROR:', error);
  }

  // Commands run with the server's prefix, or without one for users with no-prefix access
  const guildPrefix = getPrefix(message.guild.id);
  const usesPrefix = message.content.startsWith(guildPrefix);
  const hasNoPrefix = noprefixStore.hasAccess(message.guild.id, message.author.id);
  if (!usesPrefix && !hasNoPrefix) return;
  const body = usesPrefix ? message.content.slice(guildPrefix.length) : message.content;

  const args = body.trim().split(/\s+/);
  const commandName = args.shift()?.toLowerCase();
  if (!commandName) return;

  const command = client.commands.get(commandName);
  if (!command) return;

  // Commands turned off in this channel (the bot owner is never blocked)
  if (message.author.id !== String(config.ownerId) && disabledStore.isDisabled(message.guild.id, message.channel.id, command.name)) {
    const displayName = message.member?.displayName || message.author.username;
    const notice = await message.reply({
      components: [
        new ContainerBuilder()
          .setAccentColor(0xED4245)
          .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`${EMOJIS.cross2} | ${displayName}, \`${command.name}\` is currently disabled in this channel.`)
          )
      ],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    }).catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => {}), 3000);
    return;
  }

  // The bot owner passes every permission check the commands make, in any server
  if (message.author.id === String(config.ownerId) && message.member && bypassStore.isOn(message.guild.id)) {
    const ownerPermissions = new PermissionsBitField(PermissionsBitField.All);
    ownerPermissions.has = () => true;
    ownerPermissions.any = () => true;
    ownerPermissions.missing = () => [];
    Object.defineProperty(message.member, 'permissions', { value: ownerPermissions, configurable: true });
  }

  try {
    await command.execute(message, args, client);
  } catch (error) {
    console.error(`❌ Error running command "${commandName}":`);
    console.error(error);
    await message.reply('❌ An error occurred while running this command.').catch(() => {});
  }
});

// ========================================
// CLEAN VOICE DISCONNECT
// ========================================
function cleanupVoiceConnections() {
  console.log('🔌 Disconnecting from voice channels...');
  const connections = getVoiceConnections();
  for (const connection of connections.values()) {
    try {
      connection.destroy();
    } catch (error) {
      console.error('❌ Failed to destroy voice connection:', error);
    }
  }
}

// ========================================
// CLEAN SHUTDOWN
// ========================================
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`📴 Received ${signal}. Shutting down...`);
  cleanupVoiceConnections();

  try {
    recordSessionOnShutdown(process.uptime());
  } catch (error) {
    console.error('❌ Failed to record uptime streak:', error);
  }

  try {
    client.destroy();
  } catch (error) {
    console.error('❌ Shutdown error:', error);
  }

  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// ========================================
// GAN (anonymous chat): starts once the bot is up
// ========================================
startGan(client).catch(error => console.error('GAN failed to start:', error));

// Worldchat: a normal chat across servers through webhooks.
startWorldchat(client).catch(error => console.error('Worldchat failed to start:', error));

// ========================================
// LOGIN
// ========================================
client.login(config.token);
