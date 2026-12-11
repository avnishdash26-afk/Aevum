const { getAiReplyEnabled, setAiReplyEnabled } = require('../../systems/aiReplySettings');

module.exports = {
  name: 'ai-reply',
  aliases: [],
  async execute(message, args) {
    const value = args[0]?.toLowerCase();

    if (value !== 'true' && value !== 'false') {
      const current = getAiReplyEnabled(message.guild.id);
      await message.reply(`Usage: \`!ai-reply <true/false>\`. Currently: **${current ? 'enabled' : 'disabled'}**.`);
      return;
    }

    setAiReplyEnabled(message.guild.id, value === 'true');
    await message.reply(`✅ AI reply-chain conversations are now **${value === 'true' ? 'enabled' : 'disabled'}** in this server.`);
  },
};
