# Team portal

The team portal lives at `/team`. It holds the team agreement (`/team/agreement`),
the team terms of service (`/team/terms`), a framed view of the team Etherpad
at `pad.tripsit.me` (`/team/pad`) and a test page for the new guest webchat
(`/team/webchat`, see [webchat.md](webchat.md#team-test-page)). Only members who
currently hold the
**Team TripSit** Discord role can open it.

Members who also hold the **Moderator** role get a moderator section: a
"Moderators" list on `/team` and an "Appeal review" link to the ban appeal queue
at `/team/appeals` (see [staff-appeal-review.md](staff-appeal-review.md)), and a
read-only moderation log at `/team/moderation`.

## How access works

The portal reuses the staff sign-in described in
[staff-appeal-review.md](staff-appeal-review.md): the same confidential Keycloak
client, callback (`/api/staff/auth/callback`), encrypted session cookie and
environment variables. No new Keycloak client, redirect URI, Traefik router or
website setting is needed.

1. Someone without a session who opens any `/team` page is sent to
   `/api/staff/auth/login?to=team&page=<that page>`.
2. Team sign-ins add `kc_idp_hint=discord`, so Keycloak goes straight to Discord
   rather than showing its own login form. The OAuth state starts with `team.`,
   so the callback knows which area it belongs to even if the login cookie has
   expired.
3. Before writing a session, the callback asks TripBot's
   `GET /api/v2/team/session`. TripBot resolves the Discord account linked to the
   Keycloak user, fetches their current guild membership (never cached) and
   requires `ROLE_TEAMTRIPSIT`. Anyone else gets `/team?signin=denied` and no
   session.
4. Every portal page load asks TripBot again, so someone whose role is removed
   loses access on their next click.
5. After signing in, a member returns to the portal page they asked for. Only
   `/team` and `/team/<name>` are accepted as return pages.

The session lasts as long as the Keycloak access token (capped at one hour).
When it runs out, the next page load goes back through Keycloak; with a live
Keycloak SSO session this takes no clicks.

The moderator section is hidden from other members, and its pages answer them
with 403 and no records. Hiding it is only for the page: TripBot checks the
Moderator role again on every appeals and moderation log request.

## Editing the documents

The text is in `src/content/team/agreement.md` and `src/content/team/terms.md`,
in the same markdown as `src/content/terms.md` (raw HTML is shown as text).
Unlike the public terms, these files are read on each request and only after the
role check, so their text is never in a static page or browser bundle.
`next.config.js` traces `src/content/team` into the standalone server build;
keep new team documents in that folder.

## TripBot

TripBot must be deployed with `/api/v2/team/session` before the portal will
admit anyone; until then every sign-in ends as "unavailable". The endpoint uses
TripBot's existing `KEYCLOAK_URL`, Keycloak admin credentials and
`DISCORD_GUILD_ID`. It allows 120 requests per member per minute.

| Method | Path                        | Result                                                                                                                                                                 |
| ------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/v2/team/session`      | `{ isTeamMember: true, isModerator, displayName }`; 401 without a valid token, 403 without the role, linked account or guild membership, 503 if Discord can't be asked |
| POST   | `/api/v2/team/webchat-test` | `{ pass }` for `/team/webchat`, valid for an hour; same checks and errors as above                                                                                     |

`isModerator` needs the TripBot change that added it. Against an older TripBot it
is missing, and the portal shows no moderator section.

The moderation log needs TripBot's `GET /api/v2/moderation/actions?type=NOTE&page=0`,
which returns `{ actions, hasMore }`, newest first, 25 per page. `type` is
optional. Deploy TripBot first; until then the page says the API was not found.

## The pad

`/team/pad` frames `https://pad.tripsit.me`, or `https://pad.tripsit.me/p/<name>`
with `?name=<name>` (letters, digits, `.`, `_` and `-`, up to 50 characters).
The frame is sandboxed so the pad cannot navigate the portal.

The portal does **not** protect the pad itself. Anyone who knows the address can
open `pad.tripsit.me` directly unless Etherpad has its own sign-in, for example
an OpenID Connect plugin pointed at the same Keycloak realm, or a forward-auth
check in front of it.

`pad.tripsit.me` currently sends `X-Frame-Options: allow-from https:tripsit.me`.
Browsers ignore that malformed, obsolete value, which is why framing works. To
limit framing properly, send
`Content-Security-Policy: frame-ancestors https://tripsit.me` (plus the UAT
host) instead.
