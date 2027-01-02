// DevStats Worker - receives GitHub webhooks and updates the Discord widget.
// Personal, serverless DevStats: no 24/7 server required.
//
// Routes:
//   POST /webhook/github  -> a GitHub push triggers a sync
//   GET  /setup           -> redirects to Discord OAuth (one-time setup)
//   GET  /callback        -> receives the OAuth code and stores tokens in KV
//   GET  /refresh?key=..  -> manual sync (protected by SYNC_KEY)
//   Hourly cron -> keeps "commits today" and stats fresh
//
// Secrets (wrangler secret put): DISCORD_BOT_TOKEN, DISCORD_CLIENT_SECRET,
//   GITHUB_WEBHOOK_SECRET, SYNC_KEY, and optionally GITHUB_TOKEN.
// Vars (wrangler.toml): DISCORD_APPLICATION_ID, DISCORD_USER_ID, GITHUB_USERNAME.

import widgetConfig from "./widget-config.json" with { type: "json" };

const DISCORD_API = "https://discord.com/api/v10";
const GITHUB_API = "https://api.github.com";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/webhook/github" && request.method === "POST") {
      return handleWebhook(request, env, ctx);
    }
    if (url.pathname === "/setup") {
      return Response.redirect(authorizeUrl(env, url.origin), 302);
    }
    if (url.pathname === "/callback") {
      return handleCallback(url, env, ctx);
    }
    if (url.pathname === "/refresh") {
      if (!env.SYNC_KEY || url.searchParams.get("key") !== env.SYNC_KEY) {
        return new Response("unauthorized", { status: 401 });
      }
      try {
        const result = await sync(env);
        return Response.json(result);
      } catch (e) {
        return Response.json({ ok: false, error: e.message }, { status: 500 });
      }
    }
    if (url.pathname === "/") {
      return new Response("DevStats Worker online. Use /setup uma vez, depois o webhook cuida do resto.");
    }
    return new Response("not found", { status: 404 });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(sync(env).catch((e) => console.error("cron sync failed:", e.message)));
  },
};

// ---------- GitHub webhook ----------

async function handleWebhook(request, env, ctx) {
  const event = request.headers.get("X-GitHub-Event");
  const body = await request.text();

  if (env.GITHUB_WEBHOOK_SECRET) {
    const ok = await verifySignature(body, request.headers.get("X-Hub-Signature-256"), env.GITHUB_WEBHOOK_SECRET);
    if (!ok) return new Response("invalid signature", { status: 401 });
  }

  if (event === "ping") return new Response("pong");
  if (event !== "push") return new Response("ignored");

  // Respond quickly and sync in the background.
  ctx.waitUntil(sync(env).catch((e) => console.error("webhook sync failed:", e.message)));
  return new Response("OK");
}

async function verifySignature(body, signature, secret) {
  if (!signature || !signature.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const expected = "sha256=" + [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

// ---------- Discord OAuth (one-time setup + refresh) ----------

function authorizeUrl(env, origin) {
  const params = new URLSearchParams({
    client_id: env.DISCORD_APPLICATION_ID,
    redirect_uri: origin + "/callback",
    response_type: "code",
    scope: "identify sdk.social_layer",
  });
  return "https://discord.com/oauth2/authorize?" + params;
}

async function handleCallback(url, env, ctx) {
  const code = url.searchParams.get("code");
  if (!code) return new Response("faltou o code", { status: 400 });

  const tokens = await discordTokenRequest(env, {
    grant_type: "authorization_code",
    code,
    redirect_uri: url.origin + "/callback",
  });
  await saveTokens(env, tokens);
  ctx.waitUntil(sync(env).catch((e) => console.error("post-setup sync failed:", e.message)));
  return new Response("Account connected. The widget will sync now, and the webhook handles the rest.");
}

async function discordTokenRequest(env, fields) {
  const res = await fetch(DISCORD_API + "/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.DISCORD_APPLICATION_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      ...fields,
    }),
  });
  if (!res.ok) throw new Error("Discord token HTTP " + res.status + ": " + (await res.text()));
  return res.json();
}

async function saveTokens(env, tokens) {
  const record = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + tokens.expires_in * 1000,
  };
  await env.DEVSTATS_KV.put("discord_tokens", JSON.stringify(record));
  return record;
}

async function getAccessToken(env) {
  const raw = await env.DEVSTATS_KV.get("discord_tokens");
  if (!raw) throw new Error("no tokens stored: open /setup once");
  const record = JSON.parse(raw);
  if (Date.now() < record.expires_at - 60_000) return record.access_token;
  const tokens = await discordTokenRequest(env, {
    grant_type: "refresh_token",
    refresh_token: record.refresh_token,
  });
  return (await saveTokens(env, tokens)).access_token;
}

// ---------- GitHub stats ----------

async function githubJson(env, path) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "DevStats-Worker",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (env.GITHUB_TOKEN) headers.Authorization = "Bearer " + env.GITHUB_TOKEN;
  const res = await fetch(GITHUB_API + path, { headers });
  if (!res.ok) throw new Error("GitHub HTTP " + res.status + " in " + path);
  return res.json();
}

export function formatDateInTimeZone(date = new Date(), timeZone = "America/Sao_Paulo") {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(date);
}

export async function loadProfile(env) {
  const username = env.GITHUB_USERNAME;
  const user = await githubJson(env, "/users/" + encodeURIComponent(username));

  const repos = [];
  for (let page = 1; ; page++) {
    const batch = await githubJson(env, `/users/${encodeURIComponent(username)}/repos?per_page=100&page=${page}`);
    repos.push(...batch);
    if (batch.length < 100) break;
  }

  const thirtyDaysAgo = Date.now() - 30 * 24 * 3600 * 1000;
  const active = repos.filter((r) => Date.parse(r.pushed_at) > thirtyDaysAgo).length;
  // Latest repo by latest push (updated_at changes on stars/issues/etc.).
  const latest = repos.reduce((a, r) => (!a || r.pushed_at > a.pushed_at ? r : a), null);

  // Primary language from each repo's language field (summing bytes per repo
  // would exceed the free plan's 50-subrequest limit).
  const langCount = {};
  for (const r of repos) if (r.language) langCount[r.language] = (langCount[r.language] || 0) + 1;
  const language = Object.entries(langCount).sort((a, b) => b[1] - a[1])[0]?.[0] || "Unknown";

  let lastCommit = "";
  if (latest) {
    const commits = await githubJson(env, `/repos/${latest.owner.login}/${latest.name}/commits?per_page=1`);
    lastCommit = commits[0]?.commit?.message || commits[0]?.sha || "";
  }

  // Commits today via commit search (the events API does not list
  // recent PushEvents reliably). "Today" uses the owner timezone.
  const today = formatDateInTimeZone();
  let commitsToday = 0;
  try {
    const q = encodeURIComponent(`author:${username} author-date:${today}`);
    const search = await githubJson(env, `/search/commits?q=${q}&per_page=1`);
    commitsToday = search.total_count || 0;
  } catch {
    commitsToday = 0;
  }

  return {
    username: user.login || "",
    fullName: user.name || "",
    bio: user.bio || "",
    avatarUrl: user.avatar_url || "",
    language,
    active,
    commitsToday,
    lastCommit,
    lastRepo: latest?.name || "",
  };
}

// ---------- Discord widget sync ----------

async function sync(env) {
  const [profile, accessToken] = await Promise.all([loadProfile(env), getAccessToken(env)]);

  const dynamic = [];
  const text = (name, value) => value && dynamic.push({ type: 1, name, value: String(value).slice(0, 100) });
  text("full_name", profile.fullName);
  text("bio", profile.bio);
  if (profile.avatarUrl) dynamic.push({ type: 3, name: "profile_img", value: { url: profile.avatarUrl } });
  text("language", profile.language);
  text("active", profile.active);
  text("commits_today", profile.commitsToday);
  text("last_commit", profile.lastCommit);
  text("last_repo", profile.lastRepo);

  const payload = { username: profile.username, data: { dynamic } };
  if (widgetConfig?.surfaces) payload.surfaces = widgetConfig.surfaces;

  const headers = {
    Authorization: "Bot " + env.DISCORD_BOT_TOKEN,
    "X-Access-Token": accessToken,
    "Content-Type": "application/json",
  };
  const base = `${DISCORD_API}/applications/${env.DISCORD_APPLICATION_ID}/users/${env.DISCORD_USER_ID}/identities/0`;

  let res = await fetch(base + "/profile", { method: "PATCH", headers, body: JSON.stringify(payload) });
  if (!res.ok) {
    const body = await res.text();
    if (body.includes("40106")) {
      // Identity already exists: delete and recreate it.
      await fetch(base, { method: "DELETE", headers });
      res = await fetch(base + "/profile", { method: "PATCH", headers, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error("Discord PATCH HTTP " + res.status + ": " + (await res.text()));
    } else {
      throw new Error("Discord PATCH HTTP " + res.status + ": " + body);
    }
  }
  return { ok: true, synced_at: new Date().toISOString(), profile };
}
