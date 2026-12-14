import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildOrderId,
  decideGrant,
  matchOrigin,
  midtransSignature,
  nextNonce,
  parseOrderId,
  parseOriginAllowlist,
  signatureMatches,
} from "../supabase/functions/_shared/payments";

const KEY = "SB-Mid-server-synthetic";
const USER = "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const NONCE = "abc123def456";
const ORDER = buildOrderId(USER, NONCE);

async function signed(over: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const n: Record<string, unknown> = {
    order_id: ORDER,
    status_code: "200",
    gross_amount: "149000.00",
    transaction_status: "settlement",
    currency: "IDR",
    ...over,
  };
  n["signature_key"] ??= await midtransSignature(
    String(n["order_id"]),
    String(n["status_code"]),
    String(n["gross_amount"]),
    KEY,
  );
  return n;
}
const opts = { serverKey: KEY, priceIdr: 149000 };

test("PAY-01 order ids stay within Midtrans' 50 character limit and round-trip", () => {
  assert.equal(ORDER.length <= 50, true);
  assert.equal(parseOrderId(ORDER), USER);
  assert.equal(parseOrderId("MAY-not-a-uuid-abc123def456"), null);
  assert.equal(parseOrderId(undefined), null);
  assert.throws(() => buildOrderId("nope", NONCE));
  // Short, non-hex, or uppercase nonces are rejected so a legacy 9-char base36 slug cannot
  // be re-used under the new collision-resistant format.
  assert.throws(() => buildOrderId(USER, "abcdef0123"));
  assert.throws(() => buildOrderId(USER, "ABCDEF012345"));
  assert.throws(() => buildOrderId(USER, "abc-def-ghi-jkl"));
});

test("PAY-01b nextNonce is cryptographically random and never repeats under tight loops", () => {
  // Double-clicks two milliseconds apart must never produce the same order id. The old
  // 9-char base36 slug taken from Date.now() did, and Midtrans rejects order_id duplicates.
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const n = nextNonce();
    assert.match(n, /^[0-9a-f]{12}$/);
    assert.equal(seen.has(n), false, `collision at ${i}: ${n}`);
    seen.add(n);
  }
});

test("PAY-02 a signed settlement for the exact price grants the member that owns the order", async () => {
  assert.deepEqual(await decideGrant(await signed(), opts), {
    action: "grant",
    userId: USER,
    reference: `midtrans:${ORDER}`,
  });
  assert.equal(
    (
      await decideGrant(
        await signed({ transaction_status: "capture", fraud_status: "accept" }),
        opts,
      )
    ).action,
    "grant",
  );
});

test("PAY-03 forged, tampered, or unsigned notifications are quietly ignored (never rejected)", async () => {
  // Returning 401/400 for a bad signature tells a probing attacker they got the signature
  // formula wrong. Returning a benign "ignore" with no grant does not.
  assert.deepEqual(await decideGrant(await signed({ signature_key: "0".repeat(128) }), opts), {
    action: "ignore",
    reason: "bad_signature",
  });
  const tampered = await signed();
  tampered["gross_amount"] = "1.00";
  const t = await decideGrant(tampered, opts);
  assert.equal(t.action, "ignore");
  assert.equal((await decideGrant({ order_id: ORDER }, opts)).action, "ignore");
  assert.equal(
    (await decideGrant(await signed(), { serverKey: "other-key", priceIdr: 149000 })).action,
    "ignore",
  );
});

test("PAY-04 unsettled, partial, foreign-currency and unknown orders are acknowledged but ignored", async () => {
  for (const status of ["pending", "deny", "expire", "cancel", "refund"])
    assert.deepEqual(await decideGrant(await signed({ transaction_status: status }), opts), {
      action: "ignore",
      reason: "not_settled",
    });
  assert.equal(
    (
      await decideGrant(
        await signed({ transaction_status: "capture", fraud_status: "challenge" }),
        opts,
      )
    ).action,
    "ignore",
  );
  assert.deepEqual(await decideGrant(await signed({ gross_amount: "1000.00" }), opts), {
    action: "ignore",
    reason: "wrong_amount",
  });
  assert.deepEqual(await decideGrant(await signed({ currency: "USD" }), opts), {
    action: "ignore",
    reason: "wrong_currency",
  });
  assert.deepEqual(await decideGrant(await signed({ order_id: "OTHER-123" }), opts), {
    action: "ignore",
    reason: "unknown_order",
  });
});

test("PAY-05 signature comparison is constant-time, matches only an exact hex equal", () => {
  const same = "a".repeat(128);
  assert.equal(signatureMatches(same, same), true);
  assert.equal(signatureMatches(same, "a".repeat(127) + "b"), false);
  assert.equal(signatureMatches(same, "a".repeat(127)), false);
  assert.equal(signatureMatches(same, undefined), false);
});

test("PAY-06 origin allowlist only accepts valid https entries and matches exact origin", () => {
  const list = parseOriginAllowlist(
    "https://maylis.app, https://preview.vercel.app , http://insecure.test , not-a-url, ",
  );
  assert.equal(list.size, 2);
  assert.equal(list.has("https://maylis.app"), true);
  assert.equal(list.has("https://preview.vercel.app"), true);
  assert.equal(matchOrigin("https://maylis.app", list), "https://maylis.app");
  assert.equal(matchOrigin("https://attacker.example", list), null);
  // A capitalised subdomain is still the same origin; URL parsing normalises it.
  assert.equal(matchOrigin("https://MAYLIS.APP", list), "https://maylis.app");
  assert.equal(matchOrigin(null, list), null);
  assert.equal(matchOrigin("", list), null);
});
