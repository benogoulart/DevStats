import test from "node:test";
import assert from "node:assert/strict";
import { verifySignature } from "../src/verify-signature.js";

const DUMMY_SECRET = "dummy-webhook-secret";
const SAMPLE_PAYLOAD = JSON.stringify({
  ref: "refs/heads/main",
  repository: { full_name: "example-user/example-repo" },
});

async function sign(body, secret = DUMMY_SECRET) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return "sha256=" + [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

test("accepts a valid sha256= signature for a mocked payload", async () => {
  const signature = await sign(SAMPLE_PAYLOAD);
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, signature, DUMMY_SECRET), true);
});

test("accepts valid signatures for empty and multi-byte UTF-8 bodies", async () => {
  for (const body of ["", JSON.stringify({ message: "café 🚀" })]) {
    const signature = await sign(body);
    assert.equal(await verifySignature(body, signature, DUMMY_SECRET), true);
  }
});

test("rejects a signature created with the wrong secret", async () => {
  const signature = await sign(SAMPLE_PAYLOAD, "other-dummy-secret");
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, signature, DUMMY_SECRET), false);
});

test("rejects a tampered payload", async () => {
  const signature = await sign(SAMPLE_PAYLOAD);
  const tampered = SAMPLE_PAYLOAD.replace("main", "feature");
  assert.equal(await verifySignature(tampered, signature, DUMMY_SECRET), false);
});

test("rejects missing, null, or empty signature headers", async () => {
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, undefined, DUMMY_SECRET), false);
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, null, DUMMY_SECRET), false);
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, "", DUMMY_SECRET), false);
});

test("rejects malformed signature prefixes and lengths", async () => {
  const valid = await sign(SAMPLE_PAYLOAD);
  const rawHex = valid.slice("sha256=".length);

  assert.equal(await verifySignature(SAMPLE_PAYLOAD, rawHex, DUMMY_SECRET), false);
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, "sha1=" + rawHex, DUMMY_SECRET), false);
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, "SHA256=" + rawHex, DUMMY_SECRET), false);
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, valid.slice(0, -1), DUMMY_SECRET), false);
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, valid + "0", DUMMY_SECRET), false);
});

test("rejects single-character and case-mismatched digests", async () => {
  const valid = await sign(SAMPLE_PAYLOAD);
  const lastChar = valid.at(-1);
  const flipped = valid.slice(0, -1) + (lastChar === "0" ? "1" : "0");
  const upperHex = "sha256=" + valid.slice("sha256=".length).toUpperCase();

  assert.equal(await verifySignature(SAMPLE_PAYLOAD, flipped, DUMMY_SECRET), false);
  assert.equal(await verifySignature(SAMPLE_PAYLOAD, upperHex, DUMMY_SECRET), false);
});
