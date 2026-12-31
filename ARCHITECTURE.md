# DevStats Architecture

DevStats is a single Cloudflare Worker. It receives GitHub push webhooks,
fetches fresh stats from the GitHub API, and patches the owner's Discord
profile widget. An hourly cron runs the same sync so time-based fields
("commits today") stay correct even without pushes.

## System overview

```mermaid
graph TD
    subgraph GitHub
        Repos["All repositories<br/>(current and future)"]
        App["Private GitHub App<br/><i>push events only</i>"]
        API["GitHub REST API<br/><i>profile, repos, commit search</i>"]
        Repos -->|push| App
    end

    subgraph Cloudflare["Cloudflare (free plan)"]
        Worker["DevStats Worker<br/><i>worker/src/index.js</i>"]
        KV[("Workers KV<br/><i>Discord OAuth tokens</i>")]
        Cron["Cron trigger<br/><i>hourly</i>"]
        Worker <--> KV
        Cron --> Worker
    end

    subgraph Discord
        OAuth["Discord OAuth2<br/><i>one-time /setup</i>"]
        Widget["Profile widget<br/><i>Social SDK / Widgets v2</i>"]
    end

    App -->|"POST /webhook/github<br/>(HMAC-signed)"| Worker
    Worker -->|fetch stats| API
    Worker -->|"PATCH identity profile"| Widget
    OAuth -->|tokens| Worker
```

## Push sync flow

```mermaid
sequenceDiagram
    participant Dev as Developer
    participant GH as GitHub
    participant App as GitHub App (webhook)
    participant W as Cloudflare Worker
    participant API as GitHub API
    participant D as Discord

    Dev->>GH: git push (any repository)
    GH->>App: push event
    App->>W: POST /webhook/github (HMAC signature)
    W->>W: verify signature, respond 200 immediately
    W->>API: GET /users/{username}
    W->>API: GET /users/{username}/repos (paginated)
    W->>API: GET /repos/{latest}/commits?per_page=1
    W->>API: GET /search/commits?q=author:{username} author-date:{today}
    W->>W: build widget payload (fields capped at 100 chars)
    W->>D: PATCH /applications/{app}/users/{user}/identities/0/profile
    D-->>Dev: profile widget updated
```

## One-time setup (Discord OAuth)

```mermaid
sequenceDiagram
    participant Owner
    participant W as Cloudflare Worker
    participant D as Discord
    participant KV as Workers KV

    Owner->>W: GET /setup
    W-->>Owner: redirect to Discord OAuth (identify + sdk.social_layer)
    Owner->>D: authorize
    D-->>W: GET /callback?code=...
    W->>D: exchange code for access + refresh tokens
    W->>KV: store tokens (discord_tokens)
    W->>W: run first sync
    Note over W,KV: Later syncs refresh the access token<br/>automatically when it expires.
```

## Sync triggers

```mermaid
graph LR
    Push["GitHub push<br/>(webhook)"] --> Sync
    Cron["Hourly cron"] --> Sync
    Refresh["GET /refresh?key=...<br/>(manual, SYNC_KEY)"] --> Sync
    Setup["OAuth callback<br/>(first sync)"] --> Sync
    Sync["sync()<br/><i>fetch stats + patch widget</i>"] --> Widget["Discord profile widget"]
```

## Design notes

- **Universal webhook:** a private GitHub App installed on all repositories
  (current and future) sends every `push` to the Worker, so new repos are
  covered with zero extra setup. Per-repository webhooks also work.
- **No database:** the only persisted state is the Discord OAuth token pair
  in Workers KV. Stats are always fetched live from GitHub.
- **Latest repository** is chosen by `pushed_at`, not `updated_at`
  (stars and issues also bump `updated_at`).
- **Commits today** comes from GitHub commit search in the owner's
  timezone; the events API does not list recent pushes reliably.
- **Free-plan budget:** primary language is derived from each repo's
  language field instead of per-repo byte counts, keeping subrequests
  well under the 50-per-invocation limit.
- **Single user by design:** Discord Widgets v2 currently only render on
  the application owner's profile, so the Worker serves exactly one
  Discord user and one GitHub account.
