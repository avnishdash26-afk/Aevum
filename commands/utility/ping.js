const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags
} = require("discord.js");

const config = require("../../config");
const EMOJIS = require("../../utils/emojis");

const REFRESH_BUTTON = "ping_refresh";
const COLLECTOR_TIMEOUT = 60_000;

// ========================================
// LATENCY HELPERS
// ========================================

function getLatencyStatus(ms) {
    if (ms < 100) {
        return {
            emoji: EMOJIS.tick,
            label: "Excellent"
        };
    }

    if (ms < 200) {
        return {
            emoji: EMOJIS.tick,
            label: "Good"
        };
    }

    if (ms < 400) {
        return {
            emoji: EMOJIS.warn,
            label: "Slow"
        };
    }

    return {
        emoji: EMOJIS.cross,
        label: "Critical"
    };
}

function formatLatency(ms) {
    if (!Number.isFinite(ms) || ms < 0) return "N/A";
    return `${Math.round(ms)} ms`;
}

function createPingContainer({
    responseLatency,
    apiLatency,
    heartbeatLatency,
    interactionLatency = null
}) {
    const responseStatus = getLatencyStatus(responseLatency);
    const apiStatus = getLatencyStatus(apiLatency);

    const heartbeatStatus =
        Number.isFinite(heartbeatLatency) && heartbeatLatency >= 0
            ? getLatencyStatus(heartbeatLatency)
            : {
                emoji: EMOJIS.warn,
                label: "Unavailable"
            };

    const container = new ContainerBuilder()
        .setAccentColor(config.embedColor)
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `# ${EMOJIS.clock} **Aevum Latency Monitor**\n` +
                `-# Real-time connection diagnostics`
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder()
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `## ${EMOJIS.arrow} Response Latency\n` +
                `${responseStatus.emoji} **${formatLatency(responseLatency)}**\n` +
                `-# ${responseStatus.label} · Time between your message and the bot's reply`
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder()
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `## ${EMOJIS.star} Discord API Latency\n` +
                `${apiStatus.emoji} **${formatLatency(apiLatency)}**\n` +
                `-# ${apiStatus.label} · Approximate REST request round-trip time`
            )
        )
        .addSeparatorComponents(
            new SeparatorBuilder()
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `## ${EMOJIS.clock} WebSocket Heartbeat\n` +
                `${heartbeatStatus.emoji} **${formatLatency(heartbeatLatency)}**\n` +
                `-# ${heartbeatStatus.label} · Gateway heartbeat latency`
            )
        );

    if (interactionLatency !== null) {
        container
            .addSeparatorComponents(
                new SeparatorBuilder()
            )
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `## ${EMOJIS.arrow} Refresh Latency\n` +
                    `**${formatLatency(interactionLatency)}**\n` +
                    `-# Approximate time since the refresh interaction was created`
                )
            );
    }

    container
        .addSeparatorComponents(
            new SeparatorBuilder()
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `-# Use the button below to refresh the measurements.`
            )
        )
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(REFRESH_BUTTON)
                    .setLabel("Refresh Latency")
                    .setEmoji("🔄")
                    .setStyle(ButtonStyle.Primary)
            )
        );

    return container;
}

function createErrorContainer(reason) {
    return new ContainerBuilder()
        .setAccentColor(config.embedColor)
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `${EMOJIS.cross} | ${reason}`
            )
        );
}

// ========================================
// COMMAND
// ========================================

module.exports = {
    name: "ping",
    aliases: [],

    async execute(message, args) {
        let sentMessage;
        let collector;

        try {
            // --------------------------------
            // INITIAL MEASUREMENTS
            // --------------------------------

            const requestStartedAt = Date.now();

            const initialResponse = createPingContainer({
                responseLatency: 0,
                apiLatency: 0,
                heartbeatLatency: message.client.ws.ping
            });

            sentMessage = await message.reply({
                components: [initialResponse],
                flags: MessageFlags.IsComponentsV2,
                allowedMentions: {
                    repliedUser: false
                }
            });

            const responseLatency = Math.max(
                0,
                sentMessage.createdTimestamp - message.createdTimestamp
            );

            const apiLatency = Math.max(
                0,
                sentMessage.createdTimestamp - requestStartedAt
            );

            const heartbeatLatency = message.client.ws.ping;

            const container = createPingContainer({
                responseLatency,
                apiLatency,
                heartbeatLatency
            });

            await sentMessage.edit({
                components: [container],
                flags: MessageFlags.IsComponentsV2
            });

            // --------------------------------
            // REFRESH BUTTON
            // --------------------------------

            collector = sentMessage.createMessageComponentCollector({
                filter: interaction =>
                    interaction.customId === REFRESH_BUTTON,
                time: COLLECTOR_TIMEOUT,
                idle: COLLECTOR_TIMEOUT
            });

            collector.on("collect", async interaction => {
                if (interaction.user.id !== message.author.id) {
                    await interaction.reply({
                        content:
                            `${EMOJIS.cross} | Only the person who ran this command can refresh it.`,
                        ephemeral: true
                    }).catch(() => {});

                    return;
                }

                try {
                    const refreshStartedAt = Date.now();
                    const currentHeartbeat = message.client.ws.ping;

                    // Acknowledge the component interaction promptly.
                    await interaction.deferUpdate();

                    const refreshLatency = Math.max(
                        0,
                        Date.now() - refreshStartedAt
                    );

                    const refreshedContainer = createPingContainer({
                        responseLatency,
                        apiLatency: Math.max(
                            0,
                            Date.now() - refreshStartedAt
                        ),
                        heartbeatLatency: currentHeartbeat,
                        interactionLatency: refreshLatency
                    });

                    await sentMessage.edit({
                        components: [refreshedContainer],
                        flags: MessageFlags.IsComponentsV2
                    });
                } catch (error) {
                    console.error(
                        "[PING] Failed to refresh latency:",
                        error
                    );
                }
            });

            collector.on("end", async () => {
                try {
                    const finalContainer = new ContainerBuilder()
                        .setAccentColor(config.embedColor)
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `# ${EMOJIS.clock} **Aevum Latency Monitor**\n` +
                                `-# The refresh session has expired. Run \`${config.prefix}ping\` again to start a new session.`
                            )
                        );

                    await sentMessage.edit({
                        components: [finalContainer],
                        flags: MessageFlags.IsComponentsV2
                    });
                } catch {
                    // The message may have been deleted.
                }
            });
        } catch (error) {
            console.error("[PING] Command error:", error);

            const errorContainer = createErrorContainer(
                "Unable to measure latency right now. Please try again."
            );

            if (sentMessage) {
                await sentMessage.edit({
                    components: [errorContainer],
                    flags: MessageFlags.IsComponentsV2
                }).catch(() => {});
            } else {
                await message.reply({
                    components: [errorContainer],
                    flags: MessageFlags.IsComponentsV2,
                    allowedMentions: {
                        repliedUser: false
                    }
                }).catch(() => {});
            }
        }
    }
};

