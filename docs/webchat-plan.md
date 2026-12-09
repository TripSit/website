# TripSit guest webchat plan

Planning only, 2026-12-09. No application, Discord, deployment, or CI/CD changes.

## Goal

Replace WidgetBot with a small, account-free support chat. A visitor chooses a
display name, describes their situation, and talks to volunteers in exactly one
support thread under Discord's configured `#tripsit` channel. Volunteers continue
working in Discord. The visitor is a website guest, not a Discord guild member.

## Current webchat check

An HTTP HEAD request followed redirects from `https://chat.tripsit.me` to
`https://tripsit.me/webchat/`, then `/webchat`, which returned HTTP 200.
This establishes page reachability, not WidgetBot health. The browser widget's
runtime error and the underlying outage cause remain unconfirmed.

`src/components/Webchat.tsx` dynamically loads `@widgetbot/react-embed`, with a
production shard at `https://emerald.widgetbot.io`. `src/pages/webchat.tsx` hosts
the embed. Keep the existing public entry URLs when replacing it.

## Existing TripBot behavior to preserve

Source: sibling repository `../tripbot`:

- `src/discord/utils/tripsitme.ts`, `tripsitmeButton`: intake asks
  "What substance? How much taken? How long ago?" (120 characters) and
  "What's going on? Give us the details!" (1,100 characters).
- `tripSitMe`: creates a private, non-invitable thread under the configured
  `channel_tripsit`; posts welcome/intake information; announces the request in
  the staff coordination channel; records a `TRIPSIT` ticket.
- Team controls cover ownership, backup, a separate staff discussion thread,
  and prompting resolution. The user has an "I'm good now!" control.
- `src/global/utils/tickets.ts`: lifecycle timestamps use three days to archive
  and six days to delete in production, with shorter development intervals.
  These lifecycle timers are separate from Discord's thread auto-archive setting.
- `src/discord/utils/tripsitResponseReminder.ts`: unanswered-request handling
  currently assumes a Discord user and needs an explicit guest path.
- `src/prisma/tripbot/schema.prisma`: tickets require a `users` record, but
  `users.discord_id` is nullable. Existing ticket handlers frequently fetch a
  Discord member; nullable identity alone does not make guests supported.

Keep intake and message content in Discord, following the current ticket design;
do not copy support transcripts into database fields, analytics, or logs.

## Visitor experience

1. Show a small form: "What should we call you?", the existing substance/timing
   question, and the existing situation question. Explain who can read the
   conversation and preserve TripSit's approved emergency/support wording.
   Allow a non-substance situation to be described without inventing an answer.
2. Submit creates one session and one support thread. Show progress and an
   actionable error if creation fails. Repeated clicks/retries reuse that request.
3. Replace the form with the conversation, a text box, send control, connection
   status, and "I'm good now!". No server/channel browser, member list, DMs,
   attachments, reactions, voice, or unrelated Discord navigation in v1.
4. Show visitor and volunteer names, timestamps, pending/failed sends, and
   waiting/owned/resolved state. Label webhook authors as web guests in Discord.
5. Refresh or a brief disconnect resumes the same conversation in the same
   browser. Losing/clearing the session means losing access; cross-device
   recovery is outside v1. Never recover a chat by display name.
6. Resolution disables sending and updates the Discord ticket. A disconnect
   alone does not resolve a request. Staff closure/deletion ends browser access
   appropriately. Reopening must be an explicit ticket action.

## Architecture

Use the existing website for UI and TripBot's existing Express API, Discord
client, and PostgreSQL database for the bridge. No second Discord bot/service.

```text
Browser -> TripBot guest API -> parent-channel webhook -> visitor's thread
Browser <- TripBot guest API <- Discord Gateway <- replies in that thread
```

- Guest posts use a dedicated webchat webhook on the configured parent channel,
  with server-selected `thread_id`, `username`, `wait=true`, and mentions disabled.
  Cap text at 2,000 characters. Only acknowledge delivery after Discord confirms.
- Helper replies arrive through TripBot's Gateway connection. Confirm enabled
  Message Content intent and private-thread visibility before rollout. Route by
  exact ticket/thread mapping; staff coordination and meta threads never enter
  the guest feed. Suppress the bridge's webhook echoes and deduplicate message IDs.
- Start with incremental browser polling, a few seconds apart, with backoff on
  failure and hidden tabs. Use bounded thread-scoped cached reads/Gateway updates
  so every browser poll does not fetch Discord history. Reconcile after reconnect
  and handle message edits/deletes, including removal from browser state.
- Reuse safe webhook formatting/rate-limit patterns from
  `src/discord/utils/chatBridge.ts`, but keep this bridge's webhook and routing
  separate from the public IRC/Matrix gateway map. Review existing message
  handlers so guest webhook output cannot trigger commands or leak to bridges.
- Serve browser API calls on the canonical website origin, routed to TripBot.
  The existing proxy already captures `/api`; verify the production routing for
  the new routes instead of assuming a Next.js endpoint will receive them.

Discord API details and official references: [research](discord-webchat-research.md).

## Session, storage, and ticket changes

Persist an opaque guest session mapped to one internal guest user and ticket.
Store the session secret hashed, with expiry/revocation, and use a Secure,
HttpOnly, SameSite cookie. Store the chosen display name on the session rather
than treating the unique `users.username` field as guest authentication.
Names may repeat; never link to an existing Discord account by name. No fake
Discord IDs, fabricated interactions, or role changes for guests.

Extract only the ticket creation/status operations needed by both the Discord
and guest paths. Keep Discord role handling in its member-specific wrapper.
Adapt ownership, backup, staff coordination, resolution, unanswered reminders,
and cleanup to resolve a ticket identity instead of always fetching a member.
Guest reminders must not direct visitors to another room or imply they can use
Discord controls. Reuse the existing retention schedule and remove guest-session
metadata and caches when its ticket is deleted.

Proposed browser API (all scoped from the cookie; no arbitrary thread IDs):

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/v2/webchat/session` | Validate intake; create/resume request |
| GET | `/api/v2/webchat/session` | Resume authorized chat and ticket state |
| GET | `/api/v2/webchat/messages?after=...` | Bounded incremental conversation |
| POST | `/api/v2/webchat/messages` | Send text with client request ID |
| POST | `/api/v2/webchat/resolve` | Resolve this session's ticket |

Persist request IDs/results to avoid duplicates on normal retries. Discord and
PostgreSQL do not share a transaction: reconcile partially created tickets and
ambiguous webhook sends rather than blindly resending or claiming exactly-once
delivery. Return an honest pending/unknown state when confirmation is lost.

Every read/write verifies session ownership, ticket lifecycle, configured guild,
and parent channel. Cursors cannot widen access. Keep bot/webhook credentials
server-side. Apply exact-origin mutation checks, input limits, escaped rendering,
per-session/IP creation and message limits, and a staff ability to revoke abusive
guest sessions. Account for shared-IP visitors and the existing API-wide limiter.
Guest identity does not inherit Discord bans; document this moderation limit.
Chat/API responses must be private/no-store and excluded from indexing.

## Implementation order and acceptance

1. In a disposable guild, prove bot-created private-thread webhook posting,
   helper access, Gateway replies/content, and archived/locked behavior. Keep
   private threads as the target. If this fails, report the constraint before
   considering a different channel layout; do not expose support via public
   threads in the existing parent as a silent fallback.
2. Implement guest identity/session storage and shared ticket operations in
   TripBot; regress existing Discord-member tickets. Add guest-aware controls,
   reminders, webhook posting, reply routing, and lifecycle cleanup.
3. Replace the website embed with the intake and narrow chat view. Preserve
   approved support copy and accessible keyboard/mobile behavior.
4. Test two simultaneous guests: neither can read/post to the other's chat,
   the parent room, or staff meta threads, even by changing request parameters.
   Verify name collisions, mentions/HTML, denied origins, missing/revoked cookies,
   closed/deleted tickets, and rate limiting.
5. Test double-submit, refresh, process restart, disconnect/reconnect, Gateway
   gaps, edits/deletes, failed sends, 429 responses, and partial create failures.
   Verify webhook echoes appear once and never trigger unrelated bot commands.
6. Run targeted TripBot Vitest/type/lint checks and website Jest/lint/build;
   complete a disposable-guild end-to-end check of helper controls, reminders,
   and cleanup. Read installed Next.js guides before implementation. Follow
   TripBot's Discord data-policy checklist before changing Discord data handling.
7. Enable behind a switch with confirmed proxy routing, secrets, permissions,
   intent configuration, and content-free operational monitoring. Deploy only
   as a separately authorized action. No CI/CD change is needed for this plan;
   any later shared pipeline changes must be mirrored across both repositories.

## Remaining validation

The embed outage cause and actual production permissions/intents are unverified.
Private-thread webhook compatibility is the first implementation gate. This plan
assumes one private support conversation per guest, without a Discord account.
