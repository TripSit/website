# Discord guest webchat bridge

Checked against Discord's official developer documentation on 2026-12-09. Research only; no integration or live Discord requests were made.

## Minimal design

A visitor can choose a display name and use a website session without a Discord account. The server posts on their behalf through an incoming webhook; this is a bridge-owned identity, not a Discord user. Use the webhook token and per-message `username` override; keep credentials server-side. [Webhook resource](https://docs.discord.com/developers/resources/webhook)

Recommended flow (design inference): issue an opaque visitor session, persist its authorized thread ID, create one thread per conversation, POST visitor messages through the parent channel webhook, receive helper messages through the bot, and deliver only that session's messages to the browser through SSE/WebSocket/polling. Authenticate the session independently of its chosen name; never accept an arbitrary browser-supplied Discord thread ID.

## Visitor messages and webhook limits

Execute `POST /webhooks/{webhook.id}/{webhook.token}?thread_id={threadId}&wait=true`, with `content`, `username`, and `allowed_mentions: { "parse": [] }`. `thread_id` must identify a thread inside that webhook's channel. Content is limited to 2,000 characters. `wait=true` returns the created message and confirmation; the default false can fail to report an unsaved message. Sending automatically unarchives the thread. `thread_name` creates a thread only for forum/media channels, so it cannot create conversations under a normal text `#tripsit`; use the bot's thread endpoint there. [Execute Webhook](https://docs.discord.com/developers/resources/webhook#execute-webhook)

## Thread visibility and closure

- A public thread is visible to everyone who can view its parent channel. A public thread in broadly visible `#tripsit` therefore exposes the conversation to those members. A helper-only parent channel can use public threads while restricting visibility through the parent.
- Private threads exist only under text channels. Helpers and the bot need membership or `MANAGE_THREADS`; the bot receives only threads it can view. Private threads require helper assignment/invitation unless helpers have moderation access.
- Archived threads are not synced at initial Gateway connection. Archive is not a durable conversation closure: sending can reopen an unlocked thread. Locked threads restrict users without `MANAGE_THREADS`; moderators retain access. Discord also limits active threads and automatically archives inactive threads. [Threads](https://docs.discord.com/developers/topics/threads)

**Unresolved private-webhook detail:** Discord's webhook and thread references document `thread_id` generically, but do not explain webhook-specific private-thread membership/access rules. Do not claim private threads are unsupported or guaranteed from these docs. Validate posting with the actual webhook, bot ownership, helper permissions, and locked/unlocked states before choosing this mode. Public threads in a restricted parent channel have clearer documented visibility semantics. [Threads: Webhooks](https://docs.discord.com/developers/topics/threads#webhooks)

The bot can create a public thread from an existing message, or call `POST /channels/{channel.id}/threads` without a message and explicitly select the thread type (11 public, 12 private); do not rely on the current private default. Thread names allow 1–100 characters. To close, use `PATCH /channels/{thread.id}` with `archived: true, locked: true`; locking requires `MANAGE_THREADS`. Also enforce closed state on the website so new guest posts cannot reopen a conversation. Adding members requires an unarchived thread. [Channel types and thread endpoints](https://docs.discord.com/developers/resources/channel)

## Helper replies and echo prevention

Use a persistent bot Gateway connection with `GUILDS` for thread lifecycle, `GUILD_MESSAGES` for message events, and privileged `MESSAGE_CONTENT` for ordinary helper text. Enable the privileged intent in the Developer Portal and request it when identifying; verified apps need approval. Without it, ordinary guild message content fields are empty except documented exceptions such as bot mentions. Fetching messages over REST does not bypass the content restriction. [Gateway intents](https://docs.discord.com/developers/events/gateway#gateway-intents)

Incoming channel webhooks only post into Discord. The documented outgoing Webhook Events list does not include ordinary guild/channel `MESSAGE_CREATE`; lobby and game-DM events are different resources. Use Gateway for helper replies. [Webhook events](https://docs.discord.com/developers/events/webhook-events)

Route replies by message `channel_id` matching the persisted thread. Ignore this bridge's webhook messages using `webhook_id`, ignore the bridge bot's own messages, and optionally ignore all bot/webhook authors. Deduplicate using Discord message IDs. These are bridge design recommendations; `webhook_id` is Discord's documented indicator of a webhook-generated message. [Message object](https://docs.discord.com/developers/resources/message#message-object)

## Permissions and rate limits

Configure channel-scoped bot permissions: `VIEW_CHANNEL`, `READ_MESSAGE_HISTORY` for recovery, the selected `CREATE_PUBLIC_THREADS`/`CREATE_PRIVATE_THREADS`, `SEND_MESSAGES_IN_THREADS`, and `MANAGE_THREADS` for reliable locking and administration. Grant `SEND_MESSAGES` if creating starter messages. Thread send permission is separate from parent-channel send permission. `MANAGE_WEBHOOKS` is needed to create/manage the webhook, not a requirement to attach a bot token to each webhook execution. Helpers need view/access and thread-send permission. [Permissions](https://docs.discord.com/developers/topics/permissions), [Create Webhook](https://docs.discord.com/developers/resources/webhook#create-webhook)

Queue outbound requests and follow rate-limit headers/buckets rather than hardcoding per-webhook throughput. On 429, honor `Retry-After`/`retry_after`. Webhook IDs/tokens are major resources in bucket calculations; sharing a parent webhook does not establish a separate quota for every visitor thread. Discord documents a 50 requests/second bot global limit; unauthenticated requests use the source IP for that global limit. Add independent website session/IP abuse limits because Discord's limits do not isolate visitors. [Rate limits](https://docs.discord.com/developers/topics/rate-limits)

