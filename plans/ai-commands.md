# Planned AI commands (contributed key pool)

Order of building: 5 first.

1. `!ai` and `!ai-reply` upgrade: use contributed keys first, then the owner's keys.
2. `!summarize`: summarise a long message, or the last N messages in the channel.
3. `!translate <language> <text>`: translate text, or the replied-to message.
4. `!explain <topic>`: plain-language explanation with examples.
5. `!code <question>`: short code help with code blocks. (built first, uses utils/aiKeyPool.js)
6. `!tldr`: one-line summary of a long reply or link.
7. `!mathsolve <problem>`: step-by-step solution, complementing `!math`.

Limits: text only. Anthropic and Gemini need their own request format and are not in the pool yet.
