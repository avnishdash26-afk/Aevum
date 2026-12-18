'use strict';
const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder
} = require('discord.js');
const config = require('../../config');
const EMOJIS = require('../../utils/emojis');
const { lookupUsername, getProfile, getNameHistory, fetchBuffer } = require('../../utils/mcProfile');
const { renderPlayerCard } = require('../../utils/mcSkinRender');
const { formatUuid } = require('../../utils/mcUuid');
const { titleFor } = require('../../utils/mcTitles');
const { ping, summarize } = require('../../utils/mcServer');
const { renderServerBanner } = require('../../utils/mcServerRender');
const favourites = require('../../utils/mcFavourites');

const V2 = MessageFlags.IsComponentsV2;
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const ADDRESS_RE = /^[A-Za-z0-9.-]+(:\d{1,5})?$/;
const COLLECT_MS = 2 * 60 * 1000;
const PLAYER_REFRESH = 'mc_refresh';
const SERVER_REFRESH = 'mc_srv:';
const FAVOURITE = 'mc_fav:';
const PICK_MENU = 'mc_fav_pick';

const panel = (text, color = config.embedColor) =>
  new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

const errorPanel = (reason, detail) =>
  panel(`${EMOJIS.cross} | ${reason}` + (detail ? `\n> ${detail}` : ''), 0xED4245);

const usagePanel = () =>
  panel(
    `- ${EMOJIS.sword} **Minecraft Usage**\n` +
    `> \`${config.prefix}minecraft <username>\` — player skin, cape, title and name history\n` +
    `> \`${config.prefix}minecraft <address>\` — live server status\n` +
    `> \`${config.prefix}minecraft <address> <address>\` — compare two servers\n` +
    `> \`${config.prefix}minecraft favourites\` — your saved servers`
  );

// ---------- Players ----------

async function buildPlayer(username) {
  const found = await lookupUsername(username);
  if (!found) return { error: ['Player not found', `No Minecraft account is called **${username}**.`] };

  const [profile, history] = await Promise.all([getProfile(found.uuid), getNameHistory(found.uuid)]);
  const skinBuffer = profile?.skinUrl ? await fetchBuffer(profile.skinUrl).catch(() => null) : null;
  const capeBuffer = profile?.capeUrl ? await fetchBuffer(profile.capeUrl).catch(() => null) : null;

  const changes = history.filter(entry => entry.changedToAt);
  const lastChangedMs = changes.length ? Math.max(...changes.map(entry => entry.changedToAt)) : 0;
  const title = titleFor(found.name);

  let png = null;
  try {
    png = await renderPlayerCard({ name: found.name, title, skinBuffer, capeBuffer, slim: profile?.skinModel === 'slim' });
  } catch (error) {
    console.error('❌ Failed to render Minecraft card:', error.message);
  }
  return { found, profile, changes: changes.length, lastChangedMs, title, capeBuffer, png };
}

function playerContainer(data, disabled = false) {
  const { found, profile, changes, lastChangedMs, title, capeBuffer, png } = data;

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('NameMC').setStyle(ButtonStyle.Link).setURL(`https://namemc.com/profile/${found.name}`),
    new ButtonBuilder().setLabel('Skin file').setStyle(ButtonStyle.Link)
      .setURL(profile?.skinUrl || 'https://namemc.com').setDisabled(!profile?.skinUrl),
    new ButtonBuilder().setCustomId(PLAYER_REFRESH).setLabel('Refresh').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
  );

  const card = new ContainerBuilder()
    .setAccentColor(config.embedColor)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `- ${EMOJIS.sword} **${found.name}**${title ? `\n> ${title}` : ''}`));

  if (png) {
    card.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder().setURL('attachment://mc-player.png')));
  } else {
    card.addTextDisplayComponents(new TextDisplayBuilder().setContent('> Image unavailable right now.'));
  }

  return card
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `**Account**\n> UUID: \`${formatUuid(found.uuid)}\`\n> Title: ${title || 'None'}\n` +
      `> Skin model: ${profile?.skinModel === 'slim' ? 'Slim' : 'Classic'}\n> Cape: ${capeBuffer ? 'Yes' : 'No'}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `**History**\n> Name changes: **${changes}**\n` +
      `> Last changed: ${lastChangedMs ? `<t:${Math.floor(lastChangedMs / 1000)}:D>` : 'Never (original name)'}`))
    .addActionRowComponents(row);
}

// ---------- Servers ----------

async function buildServer(address) {
  try {
    const { info, latency } = await ping(address);
    const data = summarize(info, latency);
    const png = await renderServerBanner({
      title: address, online: true, favicon: data.favicon,
      motdLines: data.motd, latency, players: data.players
    });
    return { address, online: true, data, png };
  } catch (error) {
    const png = await renderServerBanner({ title: address, online: false }).catch(() => null);
    return { address, online: false, error: error.message, png };
  }
}

function serverContainer(srv, index, userId, disabled = false) {
  const saved = favourites.has(userId, srv.address);
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${SERVER_REFRESH}${srv.address}`).setLabel('Refresh')
      .setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`${FAVOURITE}${srv.address}`)
      .setLabel(saved ? 'Remove favourite' : 'Add to favourites')
      .setStyle(saved ? ButtonStyle.Secondary : ButtonStyle.Success).setDisabled(disabled)
  );

  const card = new ContainerBuilder()
    .setAccentColor(srv.online ? config.embedColor : 0xED4245)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `- ${EMOJIS.sword} **${srv.address}**`));

  if (srv.png) {
    card.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder().setURL(`attachment://mc-server-${index}.png`)));
  }

  if (srv.online) {
    const d = srv.data;
    card.addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `**Status**\n> ${EMOJIS.tick} Online · **${d.latency} ms**\n` +
        `> Players: **${d.players.online} / ${d.players.max}**\n` +
        `> Version: ${d.version}${d.protocol !== null ? ` (protocol ${d.protocol})` : ''}`));
  } else {
    card.addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        `**Status**\n> ${EMOJIS.cross} Offline\n> The server may be offline, restarting, or the address is wrong.`));
  }

  return card.addSeparatorComponents(new SeparatorBuilder()).addActionRowComponents(buttons);
}

function serverFiles(list) {
  return list.flatMap((s, i) => (s.png ? [new AttachmentBuilder(s.png, { name: `mc-server-${i}.png` })] : []));
}

function serverView(list, userId, disabled = false) {
  return {
    components: list.map((s, i) => serverContainer(s, i, userId, disabled)),
    files: serverFiles(list)
  };
}

// ---------- Shared message handling ----------

async function sendView(message, view, extra = {}) {
  return message.reply({ components: view.components, files: view.files, flags: V2, allowedMentions: { parse: [] }, ...extra });
}

module.exports = {
  name: 'minecraft',
  aliases: [],
  async execute(message, args) {
    const tokens = args.map(a => String(a).trim()).filter(Boolean);
    const userId = message.author.id;

    if (tokens.length === 0) {
      return message.reply({ components: [usagePanel()], flags: V2, allowedMentions: { parse: [] } });
    }

    // Saved servers
    if (tokens.length === 1 && ['favourites', 'favorites', 'favs'].includes(tokens[0].toLowerCase())) {
      const saved = favourites.list(userId);
      if (saved.length === 0) {
        return message.reply({
          components: [errorPanel('No favourites yet', `Check a server with \`${config.prefix}minecraft <address>\` and press **Add to favourites**.`)],
          flags: V2, allowedMentions: { parse: [] }
        });
      }
      const menu = new StringSelectMenuBuilder()
        .setCustomId(PICK_MENU)
        .setPlaceholder('Pick a saved server to check')
        .addOptions(saved.slice(0, 25).map(a => ({ label: a.slice(0, 100), value: a.slice(0, 100) })));
      const card = panel(`- ${EMOJIS.sword} **Your favourite servers**\n-# ${saved.length} saved · pick one to check it live`)
        .addActionRowComponents(new ActionRowBuilder().addComponents(menu));
      const sent = await message.reply({ components: [card], flags: V2, allowedMentions: { parse: [] } });
      const pick = sent.createMessageComponentCollector({ time: COLLECT_MS });
      pick.on('collect', async interaction => {
        if (interaction.user.id !== userId) {
          await interaction.reply({ components: [errorPanel('Not your list', 'Only the person who ran this can pick.')], flags: V2 | MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        const address = interaction.values[0];
        await interaction.deferReply().catch(() => {});
        const srv = await buildServer(address);
        await interaction.editReply({ ...serverView([srv], userId), flags: V2 }).catch(() => {});
      });
      return;
    }

    // Two addresses: compare
    if (tokens.length === 2 && tokens.every(t => ADDRESS_RE.test(t) && /[.:]/.test(t))) {
      const list = await Promise.all(tokens.map(buildServer));
      return serverRun(message, list, userId);
    }

    // One address: live status
    if (tokens.length === 1 && ADDRESS_RE.test(tokens[0]) && /[.:]/.test(tokens[0])) {
      const list = [await buildServer(tokens[0])];
      return serverRun(message, list, userId);
    }

    // One username: player card
    if (tokens.length === 1 && USERNAME_RE.test(tokens[0])) {
      let data;
      try {
        data = await buildPlayer(tokens[0]);
      } catch (error) {
        console.error('❌ Minecraft lookup failed:', error.message);
        return message.reply({ components: [errorPanel('Could not reach Mojang', 'Try again in a moment.')], flags: V2, allowedMentions: { parse: [] } });
      }
      if (data.error) {
        return message.reply({ components: [errorPanel(data.error[0], data.error[1])], flags: V2, allowedMentions: { parse: [] } });
      }

      let last = data;
      const sent = await message.reply({
        components: [playerContainer(last)],
        files: last.png ? [new AttachmentBuilder(last.png, { name: 'mc-player.png' })] : [],
        flags: V2, allowedMentions: { parse: [] }
      });

      const collector = sent.createMessageComponentCollector({ filter: i => i.customId === PLAYER_REFRESH, time: COLLECT_MS });
      collector.on('collect', async interaction => {
        if (interaction.user.id !== userId) {
          await interaction.reply({ components: [errorPanel('Not your command', 'Only the person who ran this can refresh it.')], flags: V2 | MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        await interaction.deferUpdate().catch(() => {});
        let fresh;
        try {
          fresh = await buildPlayer(tokens[0]);
        } catch (error) {
          console.error('❌ Minecraft refresh failed:', error.message);
          await interaction.followUp({ components: [errorPanel('Could not reach Mojang', 'Try again in a moment.')], flags: V2 | MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        if (fresh.error) {
          await interaction.followUp({ components: [errorPanel(fresh.error[0], fresh.error[1])], flags: V2 | MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        last = fresh;
        await sent.edit({
          components: [playerContainer(last)],
          attachments: [],
          files: last.png ? [new AttachmentBuilder(last.png, { name: 'mc-player.png' })] : [],
          flags: V2
        }).catch(() => {});
      });
      collector.on('end', async () => {
        await sent.edit({ components: [playerContainer(last, true)], flags: V2 }).catch(() => {});
      });
      return;
    }

    return message.reply({
      components: [errorPanel('Not a player or server', 'Usernames are 3 to 16 letters, numbers or underscores. Server addresses need a dot or a port.')],
      flags: V2, allowedMentions: { parse: [] }
    });
  }
};

// Sends one or two server cards and keeps their buttons working (Refresh, Favourite)
async function serverRun(message, list, userId) {
  let current = list;
  const sent = await sendView(message, serverView(current, userId));

  const collector = sent.createMessageComponentCollector({
    filter: i => i.customId.startsWith(SERVER_REFRESH) || i.customId.startsWith(FAVOURITE),
    time: COLLECT_MS
  });

  collector.on('collect', async interaction => {
    if (interaction.user.id !== userId) {
      await interaction.reply({ components: [errorPanel('Not your command', 'Only the person who ran this can use these buttons.')], flags: V2 | MessageFlags.Ephemeral }).catch(() => {});
      return;
    }

    if (interaction.customId.startsWith(FAVOURITE)) {
      const address = interaction.customId.slice(FAVOURITE.length);
      const result = favourites.toggle(userId, address);
      if (!result.ok) {
        await interaction.reply({ components: [errorPanel('Favourites are full', `You can save up to ${favourites.MAX_PER_USER} servers.`)], flags: V2 | MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      await interaction.update({ ...serverView(current, userId), attachments: [], flags: V2 }).catch(() => {});
      return;
    }

    const address = interaction.customId.slice(SERVER_REFRESH.length);
    await interaction.deferUpdate().catch(() => {});
    const fresh = await buildServer(address);
    current = current.map(s => (s.address === address ? fresh : s));
    await sent.edit({ ...serverView(current, userId), attachments: [], flags: V2 }).catch(() => {});
  });

  collector.on('end', async () => {
    await sent.edit({ ...serverView(current, userId, true), attachments: [], flags: V2 }).catch(() => {});
  });
}
