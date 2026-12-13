# SECURITY AND ANTI-NUKE (one category per command)
Tags: A = Aether, K = Krypton, T = Trexz (Aug), T2 = Trexz (Sep)

## Anti-nuke
- antinuke [A,K,T] — turn anti-nuke protection on or off, set punishments and logs *
- antinuke setup / status / logging / punishment [K] — configure and check anti-nuke
- antinuke toggle / enable / disable / status / help / punishment / scan [T] — control anti-nuke and scan for threats
- antinuke owner (add, list, remove, reset) [K] — manage anti-nuke owners
- antinuke whitelist (add, remove, reset, show) [K] — trusted users who skip anti-nuke
- antinuke wlrole (add, list, remove, reset) [K] — trusted roles who skip anti-nuke
- extraowner [A,T] — grant trusted users anti-nuke immunity *
- extraowner (add, remove, list, reset) [T] — manage extra owners
- mainrole [A] — protect roles from being pinged *
- nightmode [A] — strip admin from all manageable roles, restore on disable *
- whitelist [A,T] — exempt a member from anti-nuke *
- whitelisted [A,T] — list whitelisted members *
- unwhitelist [A,T] — remove a member from the whitelist *
- whitelistreset [A,T] — clear the whole whitelist *

## Automod (rule-based moderation)
- automod [K,T] — set up automatic moderation rules
- automod antiinvites / antilink / antispam [K] — block invite links, links or spam
- automod config / punishment / logging / rules (enable, disable) [K] — configure automod
- automod ignore channel add/remove/show [K] — choose channels automod skips
- automod whitelist (add, remove, reset, role, roleremove, show) [K] — exempt users or roles
- automod (enable, disable, config, punishment, whitelist) [T] — same ideas on the Trexz bot
- automod whitelist role/user add/remove, list [T] — exempt roles or users

## Jail and honeypot
- jail [T] — isolate a member, with its own help and setup
- jail (setup, enable, disable, reset, list) [T] — manage the jail system
- unjail [T] — release a jailed member
- honeypot [T,T2] — a trap channel that catches raiders
- honeypot (setup, settings, logs, info, reset, help) [T,T2] — configure and review the trap

## Lockrole (locks a role's access)
- lockrole (add, remove, show, punishment) [K] — lock a role's access
- lockrole whitelist (add, remove, reset, show) [K] — exempt users from a lockrole
