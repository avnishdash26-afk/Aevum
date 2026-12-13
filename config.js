require('dotenv').config();

module.exports = {
  // Discord
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  guildId: process.env.GUILD_ID || null,
  prefix: process.env.PREFIX || '!',
  embedColor: 0x3D6BFF,
  ownerId: process.env.OWNER_ID || null,
  supportServerUrl: process.env.SUPPORT_SERVER_URL || null,

  // Storage and media
  supabaseUrl: process.env.SUPABASE_URL || null,
  supabaseKey: process.env.SUPABASE_KEY || null,
  imageStorageChannelId: process.env.IMAGE_STORAGE_CHANNEL_ID || null,
  youtubeCookie: process.env.YOUTUBE_COOKIE || null,

  // GIF providers
  tenorApiKey: process.env.TENOR_API_KEY || null,
  giphyApiKey: process.env.GIPHY_API_KEY || null,

  // AI providers (used by utils/aiClient.js and AI agents)
  openaiApiKey: process.env.OPENAI_API_KEY || null,
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',

  nararouterApiKey: process.env.NARAROUTER_API_KEY || null,
  nararouterModel: process.env.NARAROUTER_MODEL || 'glm-5.3-free',

  openrouterApiKey: process.env.OPENROUTER_API_KEY || null,
  openrouterModel: process.env.OPENROUTER_MODEL || 'openrouter/free',

  deepseekApiKey: process.env.DEEPSEEK_API_KEY || null,
  deepseekModel: process.env.DEEPSEEK_MODEL || 'deepseek-chat',

  groqApiKey: process.env.GROQ_API_KEY || null,
  groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
};
