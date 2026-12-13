# Standing instructions

## UI
Use Discord Components V2 (ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MessageFlags.IsComponentsV2) for all bot UI, not classic EmbedBuilder.

## Workflow
Before building any command: list the maxed-out feature ideas first, wait for the user to approve, then build. Never pre-trim the list.

## Delivery
Deliver each file separately with exact placement path, full project structure, and which files to replace vs add. Never ship duplicate or old-version files.

**Always include the complete updated source code in the chat for every changed file, and the complete source code for every newly added file.** The user needs to copy the code into their live bot. Do not only update Supabase, provide a download link, or say that a file was changed. Clearly label each code block with its exact destination path, state whether to replace an existing file or create a new one, and include every required changed/new file. If the full code cannot be retrieved or verified, explain that limitation honestly instead of inventing or omitting code.

## Categories
Merge categories only when they mean the same thing, using the better name. No 25-category cap: multiple select menus in one embed are allowed.

## Emoji
Use emojis with purpose only: status, category, action, or clearer section. Never decoration after every sentence. Long embeds: emojis in every section consistently, never mixed. Use the user custom emojis in UI where they add meaning. More/less emojis are relative adjustments, not on/off.

## Errors
Bare command with no input shows a bold usage panel. Bad input shows one line: cross emoji then pipe then reason. Error messages should be clear and interactive where possible.

## Storage
Use per-feature JSON files in database/ with systems/*.js modules. Do not add Supabase data storage to the bot itself unless asked. Keep default folder structure simple.

## Safety
Never use eval() on user input. Use safe recursive-descent parsers. Math command: only math.js and mathParser.js.

## Scope
Real-money, payouts and events are out of scope. Economy stays virtual with pending claims only.

## Suggestive
Do not build lewd, gasm, spank or horny commands. Hold score gay until the user approves it.

## Copyright
Lyrics commands must link to a source, never reproduce lyrics. Do not reproduce copyrighted text.

## Testing
Build and test incrementally. Run logic tests for game and math code before delivering.

## Hosting
Galactic Hosting blocks outbound requests to waifu.pics (DNS). Use nekos.best or gifukai.com. Music needs YOUTUBE_COOKIE in .env. Run npm rebuild canvas after installing canvas.

## Cleanup
Delete temporary commands nettest.js and nara-models.js from the server once testing is over.

## Memory
Store every instruction, plan, file and status change in this Supabase project. Update it whenever a file changes.