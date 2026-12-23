# TeamTripSit login redirect

After a successful public Keycloak sign-in at /appeal, the website calls the
authenticated TripBot GET /api/v2/users/team endpoint. TripBot resolves the
linked Discord identity, fetches fresh membership in DISCORD_GUILD_ID, and
checks exactly env.ROLE_TEAMTRIPSIT.

Members go to the existing /team portal. Its separate server session and
live membership gate remain in charge of access to the agreement, terms, and
pad. Keycloak SSO handles the portal's sign-in handoff. Non-members continue to
the appeal page. If membership verification fails, appeals remain available.
The account menu shows members a Team link. The same check runs when a page
loads, so the link is ready before the menu opens, and again each time the menu
opens. A member is remembered in sessionStorage until logout or session expiry.

Deploy the TripBot endpoint before or together with the website. No new
environment variables, database migrations, callback registrations, or Discord
privileged intents are required. The existing public login state and PKCE
validation remain in use.

Privacy: only a membership yes/no is returned to the signed-in browser. No role
history is stored or sent to outside services. TripBot's privacy text and README
include the matching disclosure, as does the website's /tripbot/privacy page.
Verify the Developer Portal privacy-policy link points to the maintained policy.

Tests cover members, non-members, missing identities and guild membership,
role removal, forged query parameters, Discord failures, and the existing
appeal login flow. Live Keycloak SSO and Discord sign-in still require a
deployment smoke test with a member and a non-member.
