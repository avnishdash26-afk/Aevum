# MODERATION (one category per command)
Tags: A = Aether, K = Krypton, T = Trexz (Aug). Descriptions are from the command name unless Aether's own text is known (marked *).

## Member actions
- kick [A,K,T] — remove a member from the server *
- ban [A,K,T] — permanently ban a member *
- unban [A,K] — lift a ban by user ID or name *
- unbanall [K] — lift every ban
- mute [A,K,T] — timeout a member for a set time *
- unmute [A,K,T] — lift a timeout *
- unmuteall [T] — lift every timeout in the server
- mutedlist [T] — list members currently muted
- nick [A,K,T] — change a member's nickname *
- give [K] — give a member a role or item (check Krypton's .help for the exact effect)
- warn [A,K] — issue a warning to a member *
- warnings [A] — view a member's warnings *
- unwarn [A] — delete one specific warning *
- warn add / warn clear / warn clearall / warn list / warn remove [K] — manage warnings
- clearwarns [A] — wipe every warning on a member *
- mod (add, remove, reset, role, setup, show) [K] — manage moderator access
- modlimit (set, set admin, set mod, show, reset) [K] — limit how much moderators can do
- modstats [K] — moderator activity stats
- mc [A] — a moderator's activity summary *

## Channel actions
- lock [A,K,T] — stop everyone messaging in a channel *
- unlock [A,K,T] — allow messages again *
- lockall / unlockall [K] — do the same for every channel
- lockdown (enable, disable) [T] — lock the whole server
- hide [A,K,T] — hide a channel from everyone *
- unhide [A,K,T] — show a hidden channel again *
- hideall / unhideall [K] — do the same for every channel
- slowmode [A,K] — set a delay between messages *
- unslowmode [K] — remove the delay
- purge [A,T] — delete recent messages in bulk *
- purge bots / purge links / purge images / purge @user [T] — purge filtered by type or user
- clear (all, bot, contains, embeds, emoji, files, images, reactions, user) [K] — clear by type
- cleanchannel [A] — keep a channel free of bot messages *
- clearbots [A] — delete recent bot messages *
- clone [K] — copy a channel *
- createchannel [A] — create a channel with options *
- nukecategory [A] — wipe every channel in a category *
- nuke [T] — recreate the current channel, wiping it
- send [A] — broadcast a file as an embed *

## Message and emoji tools
- snipe [A,K,T] — show the last deleted message *
- editsnipe [A] — show the last edited message's original text *
- steal [A,T] — copy an emoji or sticker to this server *
- stealembed [A] — copy every custom emoji from an embed *
- addemoji / delemoji [K] — add or remove an emoji
- addsticker / delsticker [K] — add or remove a sticker
- stickersearch [K] — search stickers
- enlarge [K] — show an emoji or sticker large
- autoreact [A] — auto-react to a member's messages with emojis *

## Other
- prefix [K,T] — change the bot prefix for this server
- permit [A] — manage command permissions per role *
- prefix — (also listed by Owner/Setup, see 09-owner.md)

Not in this file: role commands (Custom Roles), antinuke and whitelist (Security), giveaways, and tickets.
