const config = require('../../config');
const { askAI } = require('../../utils/aiKeyPool');
const { SYSTEM_PROMPT, sendAiReply } = require('../../systems/aiChatTracker');
const { newAiRun, failAiRun, logAiRun, inputProblem, guard } = require('../../utils/aiLog');

module.exports = {
  name: 'ai',
  aliases: [],
  async execute(message, args, client) {
    const userMessage = args.join(' ');
    const run = newAiRun(client, message, `${config.prefix}ai ${userMessage}`.trim(), userMessage);

    if (!userMessage) {
      await failAiRun('AI', run, 'input', 'No message given');
      await message.reply('Say something! Usage: `!ai <your message>`');
      return;
    }

    const problem = inputProblem(userMessage, { allowLinkOnly: true });
    if (problem) {
      await failAiRun('AI', run, 'input', problem);
      await message.reply(`❌ | ${problem}`);
      return;
    }

    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userMessage },
    ];

    // Contributed keys first, then the owner's keys
    const aiStart = Date.now();
    const result = await askAI(messages, run.stats);
    run.aiMs = Date.now() - aiStart;

    if (!result) {
      await failAiRun('AI', run, 'ai', 'No AI key could answer');
      await message.reply('❌ Could not reach any AI provider right now. Try again later.');
      return;
    }

    run.provider = result.provider;
    run.model = result.model;
    run.responseText = result.text;
    run.limits = result.limits || null;

    await sendAiReply(message, result.text);

    run.ok = true;
    run.stage = 'answered';
    await logAiRun('AI', run);
  },
};
module.exports.execute = guard('AI', module.exports.execute);
