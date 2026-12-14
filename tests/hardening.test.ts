import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertBrowserKey } from "../src/lib/browser-config";
import { secureResponse, logServerFailure } from "../src/lib/http-security";
import { decimalAmount, toMinor, addAmounts } from "../src/lib/money";
test("Browser config rejects legacy service-role and new secret keys", () => {
  const jwt = (role: string) =>
    ["synthetic", btoa(JSON.stringify({ role })), "synthetic"].join(".");
  assertBrowserKey("sb_publishable_synthetic");
  assertBrowserKey(jwt("anon"));
  for (const key of [jwt("service_role"), jwt("authenticated"), "sb_secret_synthetic", "invalid"])
    assert.throws(() => assertBrowserKey(key));
});
test("Decimals outside supported precision are rejected before RPC serialization", () => {
  for (const value of [1.0001, 12.345, NaN, Infinity]) assert.throws(() => decimalAmount(value));
  for (const value of [0.01, 12.34, 999999999999.99]) assert.equal(toMinor(value) / 100, value);
});
test("Server responses have no-store, anti-framing and baseline security headers", async () => {
  const r = secureResponse(
    new Response("private", { status: 200, headers: { "content-type": "text/html" } }),
  );
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("referrer-policy"), "no-referrer");
  assert.match(r.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
  assert.equal(await r.text(), "private");
});
test("Application failure logger emits only event and generated reference", () => {
  const original = console.error;
  const lines: string[] = [];
  console.error = (x: string) => lines.push(x);
  try {
    logServerFailure("SSR_FAILURE");
  } finally {
    console.error = original;
  }
  const entry = JSON.parse(lines[0]!);
  assert.deepEqual(Object.keys(entry), ["event", "reference"]);
  assert.match(entry.reference, /^[0-9a-f-]{36}$/);
});

test("Display sums preserve cents despite binary decimal addition", () => {
  assert.equal(addAmounts(0.1, 0.2), 0.3);
  assert.equal(addAmounts(12.34, -0.35), 11.99);
  assert.ok(Number.isNaN(addAmounts(NaN, 1)));
});

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) yield* walk(full);
    else yield full;
  }
}

/** The browser bundle must never get hold of a service-role or secret Supabase key. Any file
 * that reads SUPABASE_SERVICE_ROLE_KEY belongs on the server; the easiest guarantee is for no
 * client-reachable module to even mention the name. */
test("No source file in src/ references the Supabase service-role key", () => {
  const SRC = fileURLToPath(new URL("../src/", import.meta.url));
  const offenders: string[] = [];
  for (const file of walk(SRC)) {
    if (!/\.(?:ts|tsx|js|mjs)$/.test(file)) continue;
    const text = readFileSync(file, "utf8");
    if (text.includes("SUPABASE_SERVICE_ROLE_KEY") || /\bsupabaseAdmin\b/.test(text))
      offenders.push(file);
  }
  assert.deepEqual(offenders, [], `privileged references in: ${offenders.join(", ")}`);
});

/** `.server.ts` modules are server-only; a client file (route, component, hook) that imports
 * one would drag its code and env lookups into the browser bundle. */
test("No non-.server.ts source file imports a .server module from src/", () => {
  const SRC = fileURLToPath(new URL("../src/", import.meta.url));
  const offenders: string[] = [];
  for (const file of walk(SRC)) {
    if (file.endsWith(".server.ts") || file.endsWith(".server.tsx")) continue;
    if (!/\.(?:ts|tsx)$/.test(file)) continue;
    const text = readFileSync(file, "utf8");
    if (/from\s+["'][^"']*\.server["']/.test(text)) offenders.push(file);
  }
  assert.deepEqual(offenders, [], `client files importing *.server: ${offenders.join(", ")}`);
});
