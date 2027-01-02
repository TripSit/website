# Guest webchat

`/webchat` now hosts a small support conversation instead of the WidgetBot embed.
The `chat.tripsit.me` redirect remains unchanged. Visitors choose a name and answer
TripBot's existing triage/situation questions, then see only their support thread.
The page omits the full site navigation and Discord channel list. Safety guidance
sits above the conversation, warm-line/Fireside links appear before intake, and an
expandable request summary keeps intake out of the message feed. WidgetBot stays as
the backup chat (see below). As with WidgetBot before, `/webchat` is in the
sitemap and open to search engines: people search for TripSit's live chat, and
the page holds nothing private until a visitor asks for help.

TripBot owns guest sessions, private thread creation, webhook delivery, replies,
helper controls, reminders, and retention. See the sibling repository's
`docs/guest-webchat.md` for backend setup and the API contract. The original
[plan](webchat-plan.md) and [Discord references](discord-webchat-research.md) provide
the design context.

## Runtime

The browser uses same-origin `/api/v2/webchat/*`. Route that namespace to TripBot,
as the existing reverse proxy routes `/api`. No website API proxy, new browser
credentials or public webhook URL is needed. The only website environment
variable is the optional `WEBCHAT_MODE` (see
[Switching back to WidgetBot](#switching-back-to-widgetbot)).
For local standalone Next.js development, proxy this API namespace to the local
TripBot service. A Next.js server on its own returns an unavailable-chat message.

Apply TripBot's guest migration before starting the updated backend. Set its
`WEBCHAT_ORIGIN` to the exact website origin without a trailing slash and enable
`WEBCHAT_ENABLED=true` when both deployments and Discord permissions are ready.
The backend defaults to disabled. Production deployment/migration has not been
performed. No CI/CD workflow or deployment file was changed by this feature.

## Browser behavior

- Opening the page creates nothing. When the visitor presses “Ask for
  support”, the page creates the session (`POST /session`, which sets the
  HttpOnly cookie) and then sends the request (`POST /request`). Creating the
  session first means a request whose answer is slow or lost can still be
  picked up from the session (it shows as opening) instead of leaving a Discord
  thread nobody can reach. This needs the matching TripBot change: an older
  TripBot answers a visit without a cookie with 401, which the page shows as an
  expired session (“Start a new conversation” still works).
- Refresh checks the HttpOnly session cookie. A returning visitor must choose
  **Resume conversation** before the page shows the thread, and so must a
  visitor whose other tab opened it. A request sent from this page shows its own
  conversation at once: the page checks that nothing is open just before sending.
  Names do not recover or authorize sessions. Clearing cookies loses access.
- The page polls every five seconds with backoff, displaying the latest 100
  messages as escaped plain text. Images and GIFs that volunteers post show in
  the conversation (a GIF loops silently, or waits for play with reduced
  motion); other attachments have a text placeholder. They load from TripBot's
  `/media` route, which fetches them from Discord, so the browser never
  connects to Discord; one that can't load says so. Web addresses in
  volunteers' messages become links that open in a new tab without a referrer;
  nothing else is rendered as markup. Messages from earlier days
  show their date. Replies that arrive while the tab is hidden are counted in
  its title with a soft chime (at most one every ten seconds), and returning
  to the tab checks for news at once.
- When a visitor goes quiet, a volunteer can press **🔔 Get their attention**
  in Discord. TripBot posts "_Name_ is checking in: are you still there?" in
  the conversation, and its state carries `attentionAt` for two minutes. The
  page plays a two-note chime, and if the visitor is in another tab, window or
  app, the tab's title and icon flash until they come back to it. Each request
  alerts once, even across a reload. The 🔔 Sound button beside “I’m good
  now!” turns the chimes off or on again; the choice is kept in the browser
  (`tripsit.webchat.sound`) and cleared when the visitor deletes their
  conversation. Sounds are made in the browser, so nothing is downloaded, and
  browsers only play them once the visitor has clicked or typed on the page,
  which they have by the time they're talking. A phone that has put the
  browser to sleep can't play them; the message waits in the conversation.
  An older TripBot leaves `attentionAt` out, and the page carries on as before.
- Visitors send text only. Pasting or dropping a picture or file into the
  message box is refused with an explanation (text pasted alongside a picture
  still pastes), and pictures are never shown on a visitor's own messages.
  TripBot enforces this too: it only ever posts a guest's text.
- Enter sends a message and Shift+Enter starts a new line, as in most chats
  (the hint under the box says so, except on touch screens, where the
  keyboard shows a Send key). Enter still works for an input method that is
  composing text, and does nothing while there is nothing to send.
- The page follows the rest of the site: the logo, the display font, pill
  buttons and cards, in the light or dark theme, with a soft glow behind the
  header as on the home page. The connection status is a pill with a dot:
  green when connected, amber while connecting, red when webchat is paused,
  access is blocked or the session ended. On phones only the dot shows;
  screen readers still hear the words. The request form puts the name and
  substance questions side by side on wider screens. The conversation is one
  card: its status and “I’m good now!” at the top, volunteers' messages on the
  left and the visitor's on the right as chat bubbles, and the message box
  along the bottom, which grows with the message up to about a third of the
  screen and then scrolls.
- An emoji button beside the message box opens a searchable picker of about a
  hundred emoji, inserted at the cursor. It's built in: no library and nothing
  loaded from elsewhere.
- A “Resources” button in the header opens a panel beside the chat (also in the
  backup chat) with a breathing exercise to follow, the 5-4-3-2-1 grounding
  steps, calm music playlists, trip toys, harm reduction information and other
  places to talk, drawn from TripBot's `/hr` and `/triptoys`. Every link opens
  in a new tab, so the conversation stays open. Links were checked by hand in
  December 2026 (`src/components/webchatResources.ts`).
- Pending sends retain their request ID. Uncertain delivery is shown explicitly;
  checking delivery never blindly posts another copy, and TripBot finds a
  message that did arrive. When TripBot answers that nothing was posted
  (`NOT_SENT`, a closed chat, a rate limit or another 4xx), the message stays in
  the box to change or send again.
- The visitor ends the conversation with “I’m good now!”. TripBot tells the
  thread and the team that they no longer need help. Afterwards “I need help
  again” picks the same conversation back up while TripBot still has its thread
  (`POST /session` with `restart` answers with the reopened conversation), so
  the team sees what was said before; otherwise it goes to a new request form.
  An expired session offers “Start a new conversation” instead. As for Discord
  members, a volunteer marking it resolved leaves it open until then: the page
  follows TripBot's `writable` flag, and falls back to treating only open and
  owned conversations as writable when TripBot doesn't send it. Staff
  revocation and archiving also stop browser sending. Disconnecting alone does
  not close the request.
- Privacy details show what TripBot stores for the session on the page (name,
  dates, message count, whether a network record is kept or blocked) with a
  copy to download, and explicit conversation deletion with confirmation. The
  confirmation says that deletion removes the conversation, name and browser
  access, while the support team's own notes are kept for moderation until the
  normal schedule removes them. Afterwards “Start a new conversation” goes back
  to the request form; as on a first visit, no session is created until the
  visitor asks for support. Staff coordination threads are never sent to the
  browser.

## Backup chat

The website offers a public Discord channel through WidgetBot. Both fallback
and WidgetBot-only mode show a disclosure before loading the embed. Only
**Join public chat** mounts it. Consent lasts until the embed is closed or
the page is left. The generated per-tab identity is separate from the private
intake. No private answers or messages are copied. In normal mode **Retry
private chat** checks the private session again without resending intake.
Once joined, **Open chat in a new tab** opens the same channel as the same guest
on WidgetBot's own site. Browsers that block third-party cookies (a Firefox
custom setting, for example) stop the embed from logging in; its own tab works.
The offer appears in the following cases.

- TripBot can't be reached when the page loads: no answer within 8 seconds, a
  network error, a 5xx, 403, 404 or 429, or an answer that isn't JSON (such as a
  proxy's error page). A pause or block by the support team is a real answer and
  is shown as before.
- TripBot answers `UNAVAILABLE`: the bot is offline or the support channels,
  roles or permissions are wrong, so no conversation could be opened. An open
  conversation keeps working.
- A request TripBot couldn't take: a 5xx or no answer, with no conversation
  found afterwards, or `UNAVAILABLE`.
- The visitor chooses it after a request failed to open ("Use the backup chat",
  next to "Try again", which starts over with what they wrote), or after about
  half a minute without reaching TripBot during a conversation. The page keeps
  trying meanwhile and drops the offer once TripBot answers.

Volunteers in the backup chat can't see the earlier conversation, and the page
says so.

## Switching back to WidgetBot

If TripBot's chat goes wrong, set the website's `WEBCHAT_MODE=widgetbot` and
restart the website container. The page offers the public chat choice
under the site header. It never calls TripBot.
Unset it (or set `tripbot`) and restart to bring TripBot's chat back. The page
reads the variable on each request, so no rebuild is needed.

The servers pass the website only the variables their compose file lists, so
TripSit/live's `docker-compose.website.yml` needs this line under the `website`
service's `environment:` once, before the switch can work:

```yaml
WEBCHAT_MODE: ${WEBCHAT_MODE:-}
```

Then set the value where that server keeps the website's settings (the uat
deployer reads TripSit/live's `.env` and its own `website.env`) and recreate
the website container, for example with `docker compose … up -d --no-deps
website` using the same compose and env files as the deployer, or by
redeploying. Recreating starts the existing image with the new environment;
nothing is rebuilt.

While it is set:

- Nobody can start a TripBot conversation. Visitors who were in one see
  the public chat choice, and replies in their support threads don't reach them.
  The threads stay in Discord, and a visitor's browser picks the conversation
  up again once the switch is undone, if their 6-day session hasn't run out.
- TripBot itself keeps running. To also stop its guest chat API, set TripBot's
  `WEBCHAT_ENABLED=false` (TripBot reads its whole `.env`) and restart TripBot.
  On its own, without `WEBCHAT_MODE`, that offers every visitor the
  public chat choice above, with a line saying the chat service isn't responding.

## Team test page

`/team/webchat` shows TripBot's chat to signed-in team members, whatever
`WEBCHAT_MODE` says, so the team can try it while `/webchat` still shows
WidgetBot. It uses the team portal's sign-in: someone without a session goes to
Discord sign-in, and only members TripBot reports as holding the **Team TripSit**
role see the chat.

On each load the page's server asks TripBot (`POST /api/v2/team/webchat-test`,
with the member's sign-in token) for a pass, and the page sends it with the
request. TripBot then treats the request as that member's test:

- it alerts Tripsitters only, never Helpers, including the five-minute reminder,
  "asked for help again" and **Backup**;
- the thread name says `(web TEST)`, and the intake and the team's announcement
  say it's a test and who sent it.

A banner on the page says the same. A pass lasts an hour and ends when TripBot
restarts; after that, sending a request shows "This test page has expired.
Reload it to send a test request." Reloading gets a new pass.

The test page never offers the public chat, because a "test" there would reach
the real Discord channel without being marked. When TripBot's webchat is off or
not responding, the page says so and offers **Try again**.

The test needs TripBot with this change and its `test_by` migration, plus
TripBot's `WEBCHAT_ENABLED=true`, `WEBCHAT_ORIGIN` set to this site and
`WEBCHAT_ABUSE_SECRET`. Pauses and bans apply to tests like any other request.
The test page uses the same browser session cookie as `/webchat`, so a member
with a real conversation open in this browser sees that conversation instead.

## Checks

The installed Next.js guides were read before implementation. Website checks:

```sh
npm ci --ignore-scripts
npm test -- --runInBand --runTestsByPath src/components/__tests__/WebchatPage.test.tsx --roots src
npx eslint src/components/Webchat.tsx src/components/__tests__/WebchatPage.test.tsx src/pages/webchat.tsx
npm run build
```

Use `--roots src` to avoid collecting tests from unrelated nested worktrees.

For the browser acceptance check, start the built site on local port 3010, then:

```sh
node scripts/verify-webchat-browser.mjs
```

The script intercepts chat API requests with synthetic replies, tests intake,
a volunteer's link, send, a resolved chat that stays open, resolve, paused and
blocked states, and the WidgetBot backup chat when TripBot is unavailable or
unreachable, checks horizontal overflow at 320, 390, 768, 1024, and 1440px,
and captures screenshots in a new private temporary directory whose path is
printed on completion. Mobile and desktop screenshots were visually inspected.
`WEBCHAT_TEST_ORIGIN` can select another localhost port.

The separate live TripBot integration test uses a disposable local database and
temporary development Discord channels/role. It verifies real private-thread
webhooks, shared helper controls, conversation isolation, closure, and deletion.
Its synthetic helper replies are bot-authored, with Gateway content confirmed.

The private-thread-only probe is `scripts/verify-private-thread-webhook.mjs`;
pipe it to `docker exec -i tripbot node --input-type=module` in the development TripBot container (its dependencies and
credentials are not part of the website). It refuses production/other guilds and
removes its temporary resources. On 2026-12-09 webhook posting succeeded in private,
archived, and locked/archived threads; backend session authorization therefore
enforces closure independently of Discord thread locking.

Name saving and sharing the local time and request count are independent,
unchecked choices. A confirmed opt-in saves the corresponding value with a
30-day expiry. Polls and resumes do not extend it. Expired and legacy values
are discarded on the next visit or check. Blocked storage must allow chat.
The count advances only for a confirmed opted-in request. Resetting it
withdraws sharing without changing any earlier support thread.

**Forget saved details** clears Webchat preferences and the per-tab backup
identity. It leaves the session cookie and server records alone. **Hide
conversation** conceals the thread until anyone using that session clicks
Resume. This is visual privacy only. Discreet mode suppresses private chat
chimes and tab alerts for this visit. Deletion keeps its own confirmation and
clears local preferences on success. UAT ticket retention remains 15/30
minutes from creation.

Abuse protection uses a separate, server-side keyed network hash. Moderator-created bans survive clearing local
storage or deleting a conversation and remain until manually removed. They are unrelated to the optional browser
request counter. The UI displays paused/blocked states and alternative support resources without a composer, while
cookie-owned privacy access and conversation deletion remain available. Both new-intake and full guest-messaging
pause modes are durable. See the TripBot guest-webchat operations documentation for moderator commands and the
required stable `WEBCHAT_ABUSE_SECRET`, migration, and trusted-proxy deployment checks.

Live replies use an authenticated EventSource connection to TripBot's `/events` endpoint. The API pushes refreshed
conversation state on Discord changes, rechecks access, and sends heartbeats. EventSource reconnects automatically;
HTTP polling remains as a fallback, with a slower maintenance resync during healthy streaming. Message submission
still uses the existing idempotent POST endpoint. Streams and subscriptions are bounded and cleared on disconnect.
The intake keeps a concise Discord-sharing disclosure and optional context checkbox; storage details stay in Privacy.
