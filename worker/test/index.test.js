import assert from "node:assert/strict";
import test from "node:test";
import { formatDateInTimeZone, loadProfile } from "../src/index.js";

test("formatDateInTimeZone handles Sao Paulo UTC midnight boundary", () => {
  // 02:30 UTC is 23:30 on the previous day in America/Sao_Paulo (UTC-3).
  assert.equal(formatDateInTimeZone(new Date("2026-06-15T02:30:00Z")), "2026-06-14");
  // 03:30 UTC is 00:30 on the same day in America/Sao_Paulo (UTC-3).
  assert.equal(formatDateInTimeZone(new Date("2026-06-15T03:30:00Z")), "2026-06-15");
  // Midday UTC matches the same calendar day in Sao Paulo.
  assert.equal(formatDateInTimeZone(new Date("2026-06-15T15:00:00Z")), "2026-06-15");
});

test("loadProfile queries GitHub commit search with author-date in Sao Paulo timezone", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const requestedUrls = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    if (String(url).includes("/users/octocat?")) {
      return Response.json({ login: "octocat", name: "Octo", bio: "", avatar_url: "" });
    }
    if (String(url).endsWith("/users/octocat")) {
      return Response.json({ login: "octocat", name: "Octo", bio: "", avatar_url: "" });
    }
    if (String(url).includes("/users/octocat/repos")) {
      return Response.json([]);
    }
    if (String(url).includes("/search/commits")) {
      return Response.json({ total_count: 4 });
    }
    throw new Error("Unexpected URL: " + url);
  };

  const expectedToday = formatDateInTimeZone(new Date(), "America/Sao_Paulo");
  const profile = await loadProfile({ GITHUB_USERNAME: "octocat" });
  assert.equal(profile.commitsToday, 4);
  const searchUrl = requestedUrls.find((u) => u.includes("/search/commits"));
  assert.ok(searchUrl);
  assert.ok(decodeURIComponent(searchUrl).includes(`author-date:${expectedToday}`));
});
