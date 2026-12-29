// DevStats Worker — recebe o webhook do GitHub e atualiza o widget do Discord.
// Substitui o bot Java para o caso de uso pessoal: sem servidor 24/7.
//
// Rotas:
//   POST /webhook/github  -> push no GitHub dispara a sincronizacao
//   GET  /setup           -> redireciona para o OAuth do Discord (uma vez)
//   GET  /callback        -> recebe o code do OAuth e guarda os tokens no KV
//   GET  /refresh?key=..  -> sincroniza manualmente (protegido por SYNC_KEY)
//   Cron (de hora em hora) -> mantem "commits de hoje" e stats frescos
//
// Secrets (wrangler secret put): DISCORD_BOT_TOKEN, DISCORD_CLIENT_SECRET,
//   GITHUB_WEBHOOK_SECRET, SYNC_KEY e opcionalmente GITHUB_TOKEN.
// Vars (wrangler.toml): DISCORD_APPLICATION_ID, DISCORD_USER_ID, GITHUB_USERNAME.

import widgetConfig from "./widget-config.json";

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
    ctx.waitUntil(sync(env).catch((e) => console.error("cron sync falhou:", e.message)));
  },
};

// ---------- Webhook do GitHub ----------

async function handleWebhook(request, env, ctx) {
  const event = request.headers.get("X-GitHub-Event");
  const body = await request.text();

  if (env.GITHUB_WEBHOOK_SECRET) {
    const ok = await verifySignature(body, request.headers.get("X-Hub-Signature-256"), env.GITHUB_WEBHOOK_SECRET);
    if (!ok) return new Response("invalid signature", { status: 401 });
  }

  if (event === "ping") return new Response("pong");
  if (event !== "push") return new Response("ignored");

  // Responde rapido e sincroniza em segundo plano.
  ctx.waitUntil(sync(env).catch((e) => console.error("webhook sync falhou:", e.message)));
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

// ---------- OAuth do Discord (setup unico + renovacao) ----------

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
  ctx.waitUntil(sync(env).catch((e) => console.error("sync pos-setup falhou:", e.message)));
  return new Response("Conta conectada. O widget ja vai sincronizar e o webhook cuida do resto.");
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
  if (!raw) throw new Error("sem tokens: acesse /setup uma vez");
  const record = JSON.parse(raw);
  if (Date.now() < record.expires_at - 60_000) return record.access_token;
  const tokens = await discordTokenRequest(env, {
    grant_type: "refresh_token",
    refresh_token: record.refresh_token,
  });
  return (await saveTokens(env, tokens)).access_token;
}

// ---------- Stats do GitHub (mesma logica do GithubService.java) ----------

async function githubJson(env, path) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "DevStats-Worker",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (env.GITHUB_TOKEN) headers.Authorization = "Bearer " + env.GITHUB_TOKEN;
  const res = await fetch(GITHUB_API + path, { headers });
  if (!res.ok) throw new Error("GitHub HTTP " + res.status + " em " + path);
  return res.json();
}

async function loadProfile(env) {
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
  // Ultimo repo pelo ultimo push (updated_at muda com estrela/issue/etc.).
  const latest = repos.reduce((a, r) => (!a || r.pushed_at > a.pushed_at ? r : a), null);

  // Linguagem principal pela linguagem de cada repo (o Java somava bytes por
  // repo, mas isso estoura o limite de 50 subrequests do plano free).
  const langCount = {};
  for (const r of repos) if (r.language) langCount[r.language] = (langCount[r.language] || 0) + 1;
  const language = Object.entries(langCount).sort((a, b) => b[1] - a[1])[0]?.[0] || "Unknown";

  let lastCommit = "";
  if (latest) {
    const commits = await githubJson(env, `/repos/${latest.owner.login}/${latest.name}/commits?per_page=1`);
    lastCommit = commits[0]?.commit?.message || commits[0]?.sha || "";
  }

  let events;
  try {
    events = await githubJson(env, env.GITHUB_TOKEN ? "/user/events?per_page=100" : `/users/${encodeURIComponent(username)}/events?per_page=100`);
  } catch {
    // Token sem acesso a /user/events (ex.: fine-grained): usa eventos publicos.
    events = await githubJson(env, `/users/${encodeURIComponent(username)}/events/public?per_page=100`);
  }
  // "Hoje" no fuso do dono; a API de eventos nem sempre traz payload.commits,
  // entao usa payload.size/distinct_size como contagem do push.
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
  const today = dayFmt.format(new Date());
  let commitsToday = 0;
  for (const e of events) {
    if (e.type !== "PushEvent" || dayFmt.format(new Date(e.created_at)) !== today) continue;
    commitsToday += e.payload?.commits?.length || e.payload?.distinct_size || e.payload?.size || 0;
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

// ---------- Sincronizacao com o widget do Discord ----------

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
      // Identity ja existe: apaga e recria, igual ao bot Java.
      await fetch(base, { method: "DELETE", headers });
      res = await fetch(base + "/profile", { method: "PATCH", headers, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error("Discord PATCH HTTP " + res.status + ": " + (await res.text()));
    } else {
      throw new Error("Discord PATCH HTTP " + res.status + ": " + body);
    }
  }
  return { ok: true, synced_at: new Date().toISOString(), profile };
}
