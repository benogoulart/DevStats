<p align="center">
  <img src="docs/logo.png" alt="DevStats" width="300">
</p>

<p align="center">
  <strong>Your GitHub activity, live on your Discord profile.</strong>
</p>

<p align="center">
  <a href="https://github.com/benogoulart/DevStats/stargazers"><img src="https://img.shields.io/github/stars/benogoulart/DevStats?style=flat&color=yellow" alt="Stars"></a>
  <a href="https://github.com/benogoulart/DevStats/blob/main/LICENSE"><img src="https://img.shields.io/github/license/benogoulart/DevStats?style=flat" alt="License"></a>
  <a href="https://github.com/benogoulart/DevStats/commits/main"><img src="https://img.shields.io/github/last-commit/benogoulart/DevStats?style=flat" alt="Last commit"></a>
  <img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat&logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
</p>

<p align="center">
  <strong>English</strong> | <a href="README.pt-BR.md">Português (BR)</a>
</p>

---

DevStats is a serverless [Cloudflare Worker](worker/) that displays your **GitHub activity** on your Discord profile using the Discord Social SDK (Widgets v2). Every push updates the widget within seconds, and an hourly cron keeps the numbers fresh even without commits. No 24/7 server, no database — the Cloudflare free plan covers it easily.

> **Note:** Discord Widgets v2 are experimental and currently restricted to the application owner's profile. DevStats is built for that personal use case: one Discord application, one GitHub account.

## Preview

<p align="center">
  <img src="docs/widget-preview.gif" width="470" alt="DevStats Widget Preview">
</p>

## What the widget shows

| Field | Source |
|---|---|
| Avatar and name | GitHub profile |
| Bio | GitHub profile |
| Primary language | Most common language across your repos |
| Active repositories | Repos pushed to in the last 30 days |
| Latest repository | Repo with the most recent push |
| Latest commit | Most recent commit message |
| Commits today | GitHub commit search, in your timezone |

## How it works

```mermaid
graph LR
    Push["GitHub push<br/>(GitHub App webhook)"] --> Worker
    Cron["Hourly cron"] --> Worker
    Worker["Cloudflare Worker"] -->|fetch stats| API["GitHub API"]
    Worker -->|"PATCH identity profile"| Widget["Discord profile widget"]
    Worker <--> KV[("Workers KV<br/><i>OAuth tokens</i>")]
```

Full diagrams (push flow, OAuth setup, sync triggers) are in
[`ARCHITECTURE.md`](ARCHITECTURE.md).

To cover **all current and future repositories** with a single webhook, install a private GitHub App on your account with access to all repositories, subscribing only to `push` events and pointing at the Worker's `/webhook/github` endpoint. A per-repository webhook works too.

## Quick start

Full instructions are in [`worker/README.md`](worker/README.md). In short:

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create DEVSTATS_KV   # paste the id into wrangler.toml
# edit wrangler.toml: DISCORD_APPLICATION_ID, DISCORD_USER_ID, GITHUB_USERNAME, KV id
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put GITHUB_WEBHOOK_SECRET
npx wrangler secret put SYNC_KEY
npx wrangler secret put GITHUB_TOKEN           # optional, but recommended
npx wrangler deploy
```

Then add `https://<your-worker>/callback` as an OAuth2 redirect in the Discord Developer Portal, open `https://<your-worker>/setup` once to authorize, and point your GitHub webhook (or GitHub App) at `https://<your-worker>/webhook/github`.

Running into setup issues? See the [Troubleshooting & FAQ](worker/README.md#troubleshooting--faq) in `worker/README.md`.

## Repository layout

```
DevStats/
├── worker/                  # the whole app: Cloudflare Worker
│   ├── src/
│   │   ├── index.js         # webhook, OAuth setup, stats, widget sync
│   │   └── widget-config.json
│   ├── wrangler.toml
│   └── README.md            # deploy and setup guide
├── docs/                    # logo, preview, privacy policy, terms
├── ARCHITECTURE.md          # Mermaid diagrams of the Worker design
├── CONTRIBUTING.md          # how to contribute (read before opening a PR)
├── LICENSE
└── README.md
```

## Contributing

Contributions are welcome! DevStats runs as a live production Worker,
so please read [CONTRIBUTING.md](CONTRIBUTING.md) first — it covers
local development with dummy secrets, what never to commit, and how
pull requests are reviewed (deployment is maintainer-only).

New here? Start with a
[good first issue](https://github.com/benogoulart/DevStats/labels/good%20first%20issue):
adding the first tests, improving the self-hosting docs, or translating
this README. If DevStats is useful to you, a star helps others find it.

## Links

- [Privacy Policy](docs/privacy.html)
- [Terms of Service](docs/terms.html)

## License

[MIT](LICENSE)
