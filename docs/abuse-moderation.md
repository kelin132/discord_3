# Owner-reviewed abuse detection

This is an evidence-review tool, not a way to prove two people are the same person.
It never automatically bans users. Using verified WhatsApp and Discord profiles
on one account is normal; verified account links resolve to one moderation identity.
The bots cannot obtain an IP address from a phone number or Discord account.

## Private owner commands

- `.bans`: existing permanent bot/website ban records.
- `.bans active [page]`: active temporary suspensions and their end times.
- `.bans flags [page]`: open behavioral review flags.
- `.bans show <account>`: reasons, retained game events, current suspension and
  supporting matches between consenting browser/network observations.
- `.bans dismiss <flag-id>`: dismiss a false positive without banning anyone.
- `.bans suspend <account> <specific reason>`: owner-applied 72-hour suspension.
- `.bans restore <account>`: lift that temporary suspension early.

Use a WhatsApp number, full WhatsApp JID, or `discord:<id>`. Commands are restricted
to the configured owner in private messages, not ordinary moderators or staff.
The owner cannot suspend their own configured owner account.
Temporary suspensions are separate from existing permanent bans.

## Evidence rules, version 1

Only successfully persisted actions generate events; command text is not evidence.
Message IDs and battle IDs deduplicate retries.

- Five gifts from at least three accounts created no more than seven days before
  each gift, to one recipient within seven days.
- A reward-claiming account giving to the same recipient at least five times.
- At least eight PvP wins against one opponent with a win rate of at least 90%.
- At least three card trades with the same counterpart and a numeric tier gap
  of at least three in the same direction. Tier is not market value.

These are review thresholds, not claims of guilt. Unknown account ages do not
count as new. Evaluation examines at most 300 recent relevant events per action.
Legitimate collecting, households, shared phones, and friendly rivals can match.
Owners must inspect evidence and dismiss benign cases.

The hooks cover money donations, card gifts/trades, Pokémon gifts, pet gifts,
daily rewards, and completed PvP battles. Furina also monitors bulk series gifts.
The website records its daily rewards and completed player battles.
There is no historical backfill.

## Storage and enforcement

Both bots and the website must use the same existing MongoDB database.
`abuse_events` and optional `abuse_observations` expire after seven days; flags
expire after 30 days; owner audit records are retained for about 90 days.
Temporary suspension records expire 90 days after their 72-hour access deadline.
TTL cleanup can lag, so authorization always checks `endsAt` itself.

Suspension checks run server-side before protected website actions and bot
commands. Expiry needs no running timer or scheduled job. Other permanent bans
remain in force after a temporary suspension expires.

Optional website browser/network observations require per-account consent.
Hashes rotate daily; raw browser identifiers and IP addresses are never stored
in observations. Matching signals never create a ban or prove account ownership.
Users can decline without losing access, or withdraw and delete their observations.
Network collection is disabled unless a trusted edge is explicitly configured;
see the website's moderation documentation.

Keep `lib/abuseCore.mjs` identical across all three repositories.
Run `node --test test/abuse-policy.test.mjs test/abuse-linked-accounts.test.mjs test/bans-command.test.mjs`.
