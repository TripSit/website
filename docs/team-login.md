# TeamTripSit login

Website login starts at `/login`, signs in through the existing Keycloak
ban-appeals client, and returns to `/appeal`. The callback validates a one-use
state and PKCE verifier before exchanging the authorization code.

After a successful exchange, the website calls the authenticated TripBot
`GET /api/v2/users/team` endpoint. TripBot resolves the linked Discord identity
using its existing Keycloak middleware, fetches fresh membership in
`DISCORD_GUILD_ID`, and checks exactly `env.ROLE_TEAMTRIPSIT`. Administrators and
other staff roles do not substitute for this role. Production and development
use the existing environment-specific role IDs.

Team members go to `/team`; other users continue to the appeal page. If the role
service fails, appeals remain available. Visiting `/team` rechecks membership
and shows a sign-in or verification error when appropriate. The landing page
does not return private team data; any future team APIs must enforce membership
on the server. Team membership does not grant moderation permissions.

Deploy the TripBot endpoint before or together with the website. Keep the
existing Keycloak callback registration (`https://tripsit.me/appeal`) and public
client configuration. No new website environment variables, bot credentials,
database migration, or Discord privileged intents are required. The browser
requires HTTPS (or localhost) for Web Crypto during PKCE sign-in.

Privacy: TripBot reads the signed-in account's current TeamTripSit role only in
the configured TripSit server. The browser receives a membership yes/no. The
check does not save a role history or send it to outside services. This is also
disclosed on `/login` and in TripBot's `/privacy` text. The public wiki privacy
policy linked in the footer is maintained outside this repository; publish the
matching website-sign-in disclosure there and verify the existing Developer
Portal privacy-policy link still points to the maintained policy.

Regression coverage includes members, non-members, unlinked identities, absent
guild membership, role removal, forged query parameters, Discord failures,
state/PKCE, and existing appeal and moderation flows. Live Keycloak and Discord
sign-in still needs a deployment smoke test with a member and a non-member.
