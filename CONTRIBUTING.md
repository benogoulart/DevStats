# Contributing to DevStats

Thanks for your interest in DevStats! Contributions of all sizes are
welcome — documentation fixes, tests, and small code improvements are
great places to start. If you are new here, look for issues labeled
[`good first issue`](https://github.com/benogoulart/DevStats/labels/good%20first%20issue):
each one is scoped to be finishable without access to any production
system.

## Read this first: DevStats runs in production

The maintainer runs a live DevStats deployment (a Cloudflare Worker
connected to a Discord application, a GitHub account, Workers KV, and
several secrets). To keep that deployment — and your own accounts —
safe, please follow these rules:

- **Never commit real IDs, secrets, or tokens.** That includes Discord
  application/user IDs, bot tokens, client secrets, webhook secrets,
  sync keys, GitHub tokens, KV namespace IDs, and OAuth tokens. Use
  obvious placeholders such as `<your-discord-application-id>` in code,
  docs, tests, and examples.
- **Never test against the production Worker** or the maintainer's
  Discord/GitHub accounts. Do not point webhooks, OAuth redirects, or
  test payloads at the maintainer's deployment.
- **Work locally or in your own accounts only.** Use `wrangler dev`
  locally with dummy values, or deploy to your own Cloudflare account
  with your own Discord application and GitHub account if you want an
  end-to-end test.
- **Deployment is maintainer-only.** External pull requests are reviewed
  before merge, and only the maintainer deploys to production. A merged
  PR does not deploy anything by itself.
- If you accidentally commit a real secret anywhere, rotate it
  immediately and say so in the PR — do not just force-push over it.

## Project layout

DevStats is a single Cloudflare Worker:

- `worker/src/index.js` — webhook handling (HMAC signature
  verification), Discord OAuth setup, GitHub stats fetching, and the
  widget sync. The hourly cron runs the same sync.
- `worker/src/widget-config.json` — the Discord widget layout.
- `worker/wrangler.toml` — Worker configuration (vars, KV binding,
  cron trigger). Values in this file belong to a specific deployment;
  use your own placeholders locally and do not commit personal values.
- `worker/README.md` — deploy and setup guide for your own instance.
- `ARCHITECTURE.md` — diagrams of the push flow, OAuth setup, and sync
  triggers. Read this before changing sync behavior.
- `docs/` — logo, preview, privacy policy, and terms.

## Local development

Prerequisites: Node.js and a free Cloudflare account (only needed if
you deploy your own instance; local development works without one).

```bash
git clone https://github.com/benogoulart/DevStats.git
cd DevStats/worker
npx wrangler dev
```

For local secrets, create a `worker/.dev.vars` file with **dummy**
values (it is gitignored):

```ini
DISCORD_BOT_TOKEN=dummy
DISCORD_CLIENT_SECRET=dummy
GITHUB_WEBHOOK_SECRET=dummy-webhook-secret
SYNC_KEY=dummy-sync-key
```

With dummy values you can exercise the webhook signature check and
other local paths safely. Anything that needs real Discord/GitHub
responses should be mocked in tests, or tested against your own
accounts and your own deployment — never the maintainer's.

To self-host for real, follow [`worker/README.md`](worker/README.md)
with your own Cloudflare, Discord, and GitHub accounts.

## Tests

There is currently **no test suite and no CI** in this repository, and
no `package.json`. Adding tests is one of the most valuable
contributions right now — see the `good first issue` list for scoped
starting points (webhook signature verification and the
"commits today" timezone logic are the first targets).

If you add tests:

- Use mocked payloads and fixed dates; tests must not call the real
  GitHub, Discord, or Cloudflare APIs, and must not need real secrets.
- Keep the setup dependency-light and document the exact command to
  run the tests in your PR (and in this file, if you add a runner).
- Extracting a small pure helper from `worker/src/index.js` to make it
  testable is fine; keep behavior identical.

## Making a change

1. Comment on the issue you want to work on so efforts are not
   duplicated. For anything larger than a small fix, open an issue
   first to discuss the approach.
2. Fork the repository and create a branch from `main`, e.g.
   `fix/webhook-signature-test` or `docs/setup-faq`.
3. Make your change, keeping it focused. Documentation and code
   comments are in English.
4. Double-check your diff for real IDs, secrets, tokens, personal
   URLs, and production values before pushing.
5. Open a pull request describing what changed, why, and how you
   tested it locally (commands run, dummy/mocked data used).
   Reference the issue it closes, e.g. `Closes #12`.

## What not to change in a PR

- Production configuration values in `worker/wrangler.toml` (IDs, KV
  namespace, routes) — propose config changes in an issue instead.
- Secret names or the webhook/OAuth endpoints, unless the issue you
  claimed explicitly asks for it.
- Anything that requires the maintainer's accounts to verify.

## License

By contributing, you agree that your contributions are licensed under
the [MIT License](LICENSE).
