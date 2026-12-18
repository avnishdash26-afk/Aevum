const {
  MessageFlags,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  AttachmentBuilder,
} = require('discord.js');

// ========================================
// AEVUM IMAGE LINK
// Prefix: !imagelink
// Aliases: !image-link, !imglink
// ========================================

const STORAGE_CHANNEL_ID =
  process.env.IMAGE_STORAGE_CHANNEL_ID || '';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const WAIT_TIME = 60_000;

const EMOJI = '<a:BD_TICK5:1532334976081592461>';

const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
]);

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;

// ========================================
// COMPONENTS V2 RESPONSE
// ========================================

function panel(title, description, color = 0x3D6BFF) {
  const container = new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## ${title}\n${description}`
      )
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

function successPanel(url) {
  const container = new ContainerBuilder()
    .setAccentColor(0x57F287)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          `${EMOJI} **Please copy the link below for use.**`,
          '',
          'Note: **do not** delete this message or channel - the image link may no longer be valid if you do so.',
          '',
          `<${url}>`,
          '',
          '```',
          url,
          '```',
        ].join('\n')
      )
    )
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL(url)
      )
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

// ========================================
// IMAGE VALIDATION
// ========================================

function isImage(attachment) {
  if (!attachment) return false;

  const type = (attachment.contentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  return (
    IMAGE_TYPES.has(type) ||
    IMAGE_EXTENSIONS.test(attachment.name || '')
  );
}

function validateImage(attachment) {
  if (!attachment) {
    return 'Please attach an image.';
  }

  if (!isImage(attachment)) {
    return 'Please provide a supported image (PNG, JPG, GIF, WebP, AVIF or BMP).';
  }

  if (attachment.size > MAX_FILE_SIZE) {
    return 'The image must be 10 MB or smaller.';
  }

  return null;
}

// ========================================
// STORAGE CHANNEL
// ========================================

async function getStorageChannel(client) {
  if (!STORAGE_CHANNEL_ID) {
    throw new Error(
      'IMAGE_STORAGE_CHANNEL_ID environment variable is missing.'
    );
  }

  const channel = await client.channels.fetch(STORAGE_CHANNEL_ID);

  if (!channel || !channel.isTextBased() || !channel.send) {
    throw new Error('Image-storage channel is unavailable.');
  }

  return channel;
}

// ========================================
// UPLOAD IMAGE
// ========================================

async function uploadImage(client, attachment) {
  const channel = await getStorageChannel(client);

  const uploadedMessage = await channel.send({
    files: [
      {
        attachment: attachment.url,
        name: attachment.name || 'aevum-image.png',
      },
    ],
  });

  const uploadedAttachment = uploadedMessage.attachments.first();

  if (!uploadedAttachment) {
    throw new Error('Discord did not return the uploaded attachment.');
  }

  return uploadedAttachment.url;
}

// ========================================
// PREFIX COMMAND
// ========================================

async function execute(message, args, client) {
  if (!message.guild) {
    return message.reply(
      panel('Server only', 'Please use this command inside a server.')
    );
  }

  let attachment = message.attachments.find(isImage);

  // Optional direct Discord CDN image URL.
  if (!attachment && args.length) {
    const url = args.find(arg =>
      /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\//i.test(arg)
    );

    if (url) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(10_000),
        });

        const contentType = (
          response.headers.get('content-type') || ''
        ).split(';')[0].trim().toLowerCase();

        if (
          response.ok &&
          IMAGE_TYPES.has(contentType) &&
          Number(response.headers.get('content-length') || 0) <= MAX_FILE_SIZE
        ) {
          const buffer = Buffer.from(await response.arrayBuffer());

          if (buffer.length <= MAX_FILE_SIZE) {
            attachment = {
              name: 'aevum-image.png',
              size: buffer.length,
              contentType,
              buffer,
            };
          }
        }
      } catch {
        // Invalid URLs are handled by the missing-image response.
      }
    }
  }

  // Ask for an image if none was supplied.
  if (!attachment) {
    await message.reply(
      panel(
        'Image required',
        'Please upload an image with `!imagelink`, or send an image in your next message within 60 seconds.'
      )
    );

    try {
      const collected = await message.channel.awaitMessages({
        filter: msg =>
          msg.author.id === message.author.id &&
          msg.attachments.some(isImage),
        max: 1,
        time: WAIT_TIME,
        errors: ['time'],
      });

      attachment = collected.first().attachments.find(isImage);
    } catch {
      return message.channel.send(
        panel(
          'Request expired',
          'No image was received within 60 seconds. Run `!imagelink` to try again.',
          0xED4245
        )
      );
    }
  }

  const error = validateImage(attachment);

  if (error) {
    return message.reply(
      panel('Invalid image', error, 0xED4245)
    );
  }

  try {
    const channel = await getStorageChannel(client);

    let uploadedMessage;

    if (attachment.buffer) {
      uploadedMessage = await channel.send({
        files: [
          new AttachmentBuilder(attachment.buffer, {
            name: attachment.name,
          }),
        ],
      });
    } else {
      uploadedMessage = await channel.send({
        files: [
          {
            attachment: attachment.url,
            name: attachment.name || 'aevum-image.png',
          },
        ],
      });
    }

    const uploadedAttachment = uploadedMessage.attachments.first();

    if (!uploadedAttachment) {
      throw new Error('Discord did not return the uploaded attachment.');
    }

    return message.reply(successPanel(uploadedAttachment.url));
  } catch (err) {
    console.error('[Aevum ImageLink]', err);

    return message.reply(
      panel(
        'Upload failed',
        'I could not upload the image. Check the storage channel ID and ensure Aevum has View Channel, Send Messages and Attach Files permissions.',
        0xED4245
      )
    );
  }
}

module.exports = {
  name: 'imagelink',
  aliases: ['image-link', 'imglink'],
  execute,
};

