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
  `Combo feedback: <pair>` (or the start of the message), with the current rating. The
  sender's name, contact details and message go in a code block, as plain text wrapped at 80
  columns, so nothing they type can mention anyone (`@name` or `&#64;name`), reference other
  repositories' issues, or add links, images or HTML. The fence is longer than any run of
  backticks in the text, and name and contact are kept to one line. In the title, a word
  joiner after every `@` stops it reading as a mention.
- TripSit/drugs' Discord integration posts each new issue to `#content`, so the site doesn't
  post to Discord itself (a webhook post was added in #580 and removed as a duplicate).
- Everything sent is public, and the form says so above the button.
- After a successful post the page redirects (303) to `/combo/feedback?sent=<issue>`, so a
  reload doesn't send it twice.

The code is in `src/pages/combo/feedback.tsx` and `src/utils/comboFeedback.server.ts`.

## Spam

- A honeypot field (`website`) that people never see, and a minimum of 3 seconds between
  serving the form and posting it. A submission failing either is dropped, and the sender
  is still shown the thank-you page.
- A form posted from another site is dropped the same way: browsers send `Sec-Fetch-Site`
  (or, if older, `Origin`), and only this page's own form passes. That stops other pages
  from making their visitors' browsers send feedback. curl sends neither header, so this
  doesn't stop scripts.
- At most 5 issues an hour from one address (`CF-Connecting-IP`, then the first
  `X-Forwarded-For` hop; an IPv6 address counts as its whole /64) and 30 an hour overall.
  The limits are per server process.
- None of this stops a determined script, which can leave the honeypot empty and send any
  start time. The origin isn't locked to Cloudflare (Authenticated Origin Pulls is off), so
  `CF-Connecting-IP` can be forged by anyone who reaches it directly. A Cloudflare challenge
  or Turnstile on this page is what would stop scripts.

## Configuration

Set one **runtime, server-only** variable on the website container:

| Variable | Value |
| --- | --- |
| `COMBO_FEEDBACK_GITHUB_TOKEN` | A token that can create issues in TripSit/drugs |

A fine-grained personal access token limited to the TripSit/drugs repository with
**Issues: Read and write** is enough. Issues are created under the token owner's name, so a
bot account is better than a person's. Never put it in a `NEXT_PUBLIC_*` variable or a
Docker build argument.

`docker-compose.website.yml` in this repository forwards it for local runs. The servers'
compose files and env files live in TripSit/live and need the same line:

```yaml
      COMBO_FEEDBACK_GITHUB_TOKEN: ${COMBO_FEEDBACK_GITHUB_TOKEN:-}
```

Without the token the form still works for people: it explains that it can't send right
now and offers GitHub's new-issue page, filled in with their feedback. The same happens if
GitHub refuses the token or is unreachable (the error is logged), or if the rate limit is
reached.
