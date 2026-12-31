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
