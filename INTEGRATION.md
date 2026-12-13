# Premium + Special Friend implementation

This archive contains the new Premium/Special Friend modules, command files, an empty initial JSON state, and the related `.gitignore` entries.

## Files
- `systems/premiumStore.js` — serialized JSON writes, schema validation, backup, journal, atomic replacement, recovery.
- `systems/premiumManager.js` — Premium lifecycle, duration parsing, SF code handling, lockout, activation/approval, expiry and membership reconciliation.
- `systems/premiumInteractions.js` — private Components V2 button/modal interaction handling.
- `commands/utility/*.js` — Premium/SF commands and public/owner help.
- `database/premium.json` — empty initial state; the store can also create it on first run.

## Integration already recorded in the Supabase `bot_files` source snapshot
- `index.js` imports the manager/interaction handler, adds the Direct Messages intent and Channel partial, routes Premium interactions, handles owner approval replies in DMs, listens for relevant guild/member lifecycle events, and starts Premium reconciliation.
- `commands/utility/math.js` checks active Premium before running and again for each interaction on an open maths panel.
- `utils/mathParser.js` is unchanged.

Do not replace `config.js` with a test config. The bot must keep its existing real configuration and `.env` values. No Supabase schema migration is required; runtime Premium state is stored in JSON on the hosting server.

## Validation status
The new JavaScript modules and command files pass `node --check`. JSON parsing, duration boundaries, code rotation/lockout, extension/conversion, activator preservation, and JSON backup recovery were tested locally. A live Discord integration test and host deployment have not been performed in this environment.
