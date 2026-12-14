import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/** The production bundle targets Vercel. The Nitro preset is pinned in vite.config.ts so a
 * stray env variable or an accidental revert to the Cloudflare module cannot ship a bundle
 * that does not boot on Vercel. */
test("BUILD-01 vite.config.ts pins the Nitro preset to vercel", () => {
  const source = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
  assert.match(source, /preset:\s*["']vercel["']/);
  // Guard against the Cloudflare default silently coming back. Strip comments first so a
  // mention of "cloudflare-module" in an explanatory note is not confused with a real config.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  assert.doesNotMatch(code, /cloudflare-module/);
  assert.doesNotMatch(code, /lovable-fetch-bundle/);
});

/** vercel.json carries the same security headers src/server.ts applies to SSR responses,
 * because Vercel serves static assets and the manifest without passing through the handler. */
test("BUILD-02 vercel.json carries baseline security headers on every route", () => {
  const json = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const root = json.headers.find((h) => h.source === "/(.*)");
  assert.ok(root, "missing root headers rule");
  const names = new Set(root.headers.map((h) => h.key));
  for (const required of [
    "X-Content-Type-Options",
    "Referrer-Policy",
    "X-Frame-Options",
    "Permissions-Policy",
    "Content-Security-Policy",
    "Strict-Transport-Security",
  ])
    assert.ok(names.has(required), `vercel.json missing header ${required}`);
  const frame = root.headers.find((h) => h.key === "X-Frame-Options")?.value;
  assert.equal(frame, "DENY");
  const csp = root.headers.find((h) => h.key === "Content-Security-Policy")?.value;
  assert.ok(csp?.includes("frame-ancestors 'none'"));
});
