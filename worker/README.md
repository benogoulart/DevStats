# DevStats Worker (Cloudflare)

Serverless DevStats for personal use: receives the GitHub webhook, fetches
your stats, and updates your Discord profile widget. No 24/7 server and no
PC left on — the Cloudflare free plan covers it easily.

## How it works

```
push on GitHub -> webhook -> Worker -> GitHub API (stats)
                                   -> PATCH on the Discord widget
hourly cron    -> same sync (keeps the numbers fresh)
```

## Deploy (once)

Prerequisites: Node.js installed and a free Cloudflare account.

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create DEVSTATS_KV   # paste the id into wrangler.toml
# edit wrangler.toml: DISCORD_APPLICATION_ID, DISCORD_USER_ID, GITHUB_USERNAME, KV id
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put GITHUB_WEBHOOK_SECRET  # invent a long random value
npx wrangler secret put SYNC_KEY               # another one, for manual /refresh
npx wrangler secret put GITHUB_TOKEN           # optional, but recommended
npx wrangler deploy
```

The deploy prints your URL, something like
`https://devstats.<your-subdomain>.workers.dev`.

## Connect (once)

1. In the [Discord Developer Portal](https://discord.com/developers/applications),
   open your DevStats application → OAuth2 → Redirects and add
   `https://devstats.<your-subdomain>.workers.dev/callback`.
2. Open `https://devstats.<your-subdomain>.workers.dev/setup` in your browser
   and authorize. Tokens are stored in KV and refreshed automatically.
3. Point GitHub at the Worker. Two options:
   - **All repositories (recommended):** create a private GitHub App on your
     account, install it on **All repositories** (current and future),
     subscribe only to the `push` event, and set its webhook URL to
     `https://devstats.<your-subdomain>.workers.dev/webhook/github` with the
     same secret as `GITHUB_WEBHOOK_SECRET`. Read-only Contents and Metadata
     permissions are enough.
   - **Per repository:** in each repo, Settings → Webhooks → Add webhook,
     with the same payload URL, `application/json` content type, the same
     secret, and only the `push` event.

Done: every push updates your profile within seconds. To force a sync, call
`GET /refresh?key=<SYNC_KEY>`.

## Notes and limits

- There are no slash commands; setup is the `/setup` page, which is all a
  personal deployment needs.
- Primary language comes from each repo's language field, not byte counts
  (the free plan allows 50 subrequests per invocation).
- Commits today comes from GitHub commit search in the owner's timezone;
  the events API does not list recent pushes reliably.
- Single user: the Discord application owner. That matches the current
  Widgets v2 restriction.

## Troubleshooting & FAQ

All examples below use placeholders. Replace `<your-worker>` with your
own Worker origin (for example `https://devstats.<your-subdomain>.workers.dev`).

### OAuth redirect mismatch on `/setup` or `/callback`

- **Symptom:** Discord shows an invalid `redirect_uri` error after opening
  `<your-worker>/setup`, or `/callback` fails during the token exchange.
- **Likely cause:** Both `/setup` and `/callback` build `redirect_uri` as
  `<request-origin>/callback`. The URL registered in Discord does not match
  character for character (wrong subdomain, `http` instead of `https`,
  trailing slash, or missing `/callback`).
- **Fix:** In the Discord Developer Portal, open your application
  (`<your-discord-application-id>`) → OAuth2 → Redirects and add the exact
  URL `<your-worker>/callback` with no trailing slash.

### `/callback` returns `400` (`faltou o code`)

- **Symptom:** Visiting `<your-worker>/callback` directly returns HTTP `400`.
- **Likely cause:** The request is missing the `?code=...` query parameter
  supplied by Discord after authorization.
- **Fix:** Always start the flow at `<your-worker>/setup`, not `/callback`.

### GitHub webhook returns `401` (`invalid signature`)

- **Symptom:** GitHub webhook deliveries fail with HTTP `401` and body
  `invalid signature`.
- **Likely cause:** `GITHUB_WEBHOOK_SECRET` in Cloudflare does not match the
  secret configured in your GitHub App or repository webhook, the
  `X-Hub-Signature-256` header is missing, or the secret has stray whitespace
  or a newline.
- **Fix:** Set the same random string in GitHub and via
  `npx wrangler secret put GITHUB_WEBHOOK_SECRET`. Make sure the webhook
  content type is `application/json`. Never leave `GITHUB_WEBHOOK_SECRET`
  unset in a deployed Worker, because `handleWebhook` skips signature
  verification when that secret is empty.

### Widget is not updating after a push

- **Symptom:** Pushes succeed on GitHub, but your Discord profile widget
  stays stale.
- **Likely cause:** One of several links in the sync chain failed:
  - **Tokens not stored:** `sync()` throws `no tokens stored: open /setup once`
    if KV key `discord_tokens` is empty.
  - **Wrong webhook event:** `handleWebhook` returns `pong` for `ping` and
    `ignored` for every event except `push`.
  - **GitHub API error or rate limit:** Unauthenticated calls hit stricter
    rate limits when optional `GITHUB_TOKEN` is unset. Accounts with many
    repositories can also approach the free-plan 50-subrequest limit because
    repos are fetched in pages of 100.
  - **Discord token or bot error:** `DISCORD_BOT_TOKEN` or
    `DISCORD_CLIENT_SECRET` may be invalid, or the stored refresh token may
    need re-authorization. (Note: Discord error `40106` is handled
    automatically by deleting and recreating identity `0`.)
  - **Silent `commits_today` fallback:** If `/search/commits` fails, the
    Worker catches the error and sets `commits_today` to `0`.
  - **Timezone mismatch:** "Commits today" is formatted using the hardcoded
    `America/Sao_Paulo` timezone in `worker/src/index.js`.
- **Fix:**
  1. Trigger a manual sync with `GET <your-worker>/refresh?key=<SYNC_KEY>`
     to see the JSON error response directly (background webhook and cron
     errors only appear in logs).
  2. Check Cloudflare observability logs (`[observability] enabled = true`
     in `worker/wrangler.toml`) for `webhook sync failed`, `cron sync failed`,
     or `Discord PATCH HTTP ...` messages.
  3. Confirm your webhook subscribes to `push`, re-run `<your-worker>/setup`
     if tokens are missing or revoked, and consider adding `GITHUB_TOKEN` if
     you hit GitHub rate limits.

### `/refresh` returns `401` (`unauthorized`)

- **Symptom:** Calling `<your-worker>/refresh?key=<SYNC_KEY>` returns HTTP
  `401`.
- **Likely cause:** `SYNC_KEY` is not set as a secret, or the `key` query
  parameter does not match it exactly.
- **Fix:** Run `npx wrangler secret put SYNC_KEY` and call
  `<your-worker>/refresh?key=<SYNC_KEY>` using that exact value.

### KV namespace ID not pasted into `wrangler.toml`

- **Symptom:** `wrangler deploy` fails on the KV binding, or `/setup` and
  `sync()` fail because `DEVSTATS_KV` is unavailable.
- **Likely cause:** `worker/wrangler.toml` still contains the placeholder
  `YOUR_KV_NAMESPACE_ID`, or the binding name was changed from `DEVSTATS_KV`.
- **Fix:** Run `npx wrangler kv namespace create DEVSTATS_KV`, keep
  `binding = "DEVSTATS_KV"`, and replace `YOUR_KV_NAMESPACE_ID` with the
  returned `<your-kv-namespace-id>` in your local copy before deploying.
  Do not commit personal IDs to a pull request.

### Secret names mistyped (or mixed up with `[vars]`)

- **Symptom:** Auth, webhook verification, `/refresh`, or GitHub requests
  fail even though values were uploaded.
- **Likely cause:** A secret name in `wrangler secret put` does not match
  what `worker/src/index.js` reads from `env`, or a non-secret var was
  skipped.
- **Fix:** Check the exact names expected by the Worker:
  - **Secrets (`npx wrangler secret put <NAME>`):**
    - `DISCORD_BOT_TOKEN`
    - `DISCORD_CLIENT_SECRET`
    - `GITHUB_WEBHOOK_SECRET`
    - `SYNC_KEY`
    - `GITHUB_TOKEN` (optional, recommended)
  - **Plaintext vars (`[vars]` in `worker/wrangler.toml`):**
    - `DISCORD_APPLICATION_ID` (`<your-discord-application-id>`)
    - `DISCORD_USER_ID` (`<your-discord-user-id>`)
    - `GITHUB_USERNAME` (`<your-github-username>`)
  - **KV binding (`[[kv_namespaces]]` in `worker/wrangler.toml`):**
    - `DEVSTATS_KV`

### Can another user share my Worker or see the widget?

- **Symptom:** Trying to authorize a different Discord account fails, or
  the widget does not appear on someone else's profile.
- **Likely cause:** Discord Widgets v2 are currently restricted to the
  application owner's profile, and the Worker syncs a single hardcoded
  `DISCORD_USER_ID` and `GITHUB_USERNAME` pair under `identities/0`.
- **Fix:** Each person needs to self-host their own Worker, KV namespace,
  secrets, and Discord application using their own account IDs.
