# Combo chart feedback

`/combo/feedback` lets anyone suggest a change to the drug combination chart without a
GitHub account (#196). The checker's "Suggest a correction" link and each pair page's
"suggest a change" link open it, the latter with the pair filled in.

## How it works

- The page is a plain HTML form that posts back to itself; `getServerSideProps` handles the
  POST. It deliberately isn't an `/api` route: on the servers, TripBot's Traefik router
  captures `/api` on the website's hostname (see `docs/staff-appeal-review.md`).
- The server files each submission as an issue in
  [TripSit/drugs](https://github.com/TripSit/drugs/issues), labelled `combination`, titled
  `Combo feedback: <pair>` (or the start of the message), with the current rating, the
  sender's name and contact details if given, and the message quoted. A word joiner after
  every `@` stops it notifying GitHub users.
- It also posts each submission to the content team's `#content` channel on Discord through a
  webhook: the title (linked to the issue), the message, pair, name and contact, and the
  issue number, or "Not filed" when GitHub didn't take it. The post pings nobody, whatever
  the message says.
- A submission counts as sent once GitHub or Discord accepted it. A failure on the other one
  is logged.
- Everything sent is public, and the form says so above the button.
- After a successful post the page redirects (303) to `/combo/feedback?sent=<issue>`, so a
  reload doesn't send it twice.

The code is in `src/pages/combo/feedback.tsx` and `src/utils/comboFeedback.server.ts`.

## Spam

- A honeypot field (`website`) that people never see, and a minimum of 3 seconds between
  serving the form and posting it. A submission failing either is dropped, and the sender
  is still shown the thank-you page.
- At most 5 submissions an hour from one address (`CF-Connecting-IP`, then the first
  `X-Forwarded-For` hop) and 30 an hour overall. The limits are per server process.

## Configuration

Set two **runtime, server-only** variables on the website container:

| Variable | Value |
| --- | --- |
| `COMBO_FEEDBACK_GITHUB_TOKEN` | A token that can create issues in TripSit/drugs |
| `COMBO_FEEDBACK_DISCORD_WEBHOOK_URL` | A webhook URL for the `#content` channel |

A fine-grained personal access token limited to the TripSit/drugs repository with
**Issues: Read and write** is enough. Issues are created under the token owner's name, so a
bot account is better than a person's. Never put it in a `NEXT_PUBLIC_*` variable or a
Docker build argument.

For the webhook, open `#content` in Discord, then **Edit Channel → Integrations → Webhooks →
New Webhook**, name it (for example "Combo feedback") and **Copy Webhook URL**. Anyone with
the URL can post to the channel, so treat it like the token.

`docker-compose.website.yml` in this repository forwards it for local runs. The servers'
compose files and env files live in TripSit/live and need the same line:

```yaml
      COMBO_FEEDBACK_GITHUB_TOKEN: ${COMBO_FEEDBACK_GITHUB_TOKEN:-}
      COMBO_FEEDBACK_DISCORD_WEBHOOK_URL: ${COMBO_FEEDBACK_DISCORD_WEBHOOK_URL:-}
```

Either variable works without the other. With only the webhook, submissions reach Discord
and no issue is filed; with only the token, the reverse. With neither the form still works
for people: it explains that it can't send right now and offers GitHub's new-issue page,
filled in with their feedback. The same happens if GitHub and Discord both refuse or are
unreachable (the errors are logged), or if the rate limit is reached.
