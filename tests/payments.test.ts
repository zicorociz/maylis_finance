import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildOrderId,
  decideGrant,
  midtransSignature,
  parseOrderId,
} from "../supabase/functions/_shared/payments";

const KEY = "SB-Mid-server-synthetic";
const USER = "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const order = buildOrderId(USER, "abc123xyz");
const signed = (over: Record<string, unknown> = {}) => {
  const n: Record<string, unknown> = {
    order_id: order,
    status_code: "200",
    gross_amount: "149000.00",
    transaction_status: "settlement",
    currency: "IDR",
    ...over,
  };
  n["signature_key"] ??= midtransSignature(
    String(n["order_id"]),
    String(n["status_code"]),
    String(n["gross_amount"]),
    KEY,
  );
  return n;
};
const opts = { serverKey: KEY, priceIdr: 149000 };

test("PAY-01 order ids round-trip and stay within Midtrans' 50 character limit", () => {
  assert.equal(order.length <= 50, true);
  assert.equal(parseOrderId(order), USER);
  assert.equal(parseOrderId("MAY-not-a-uuid-abc"), null);
  assert.equal(parseOrderId(undefined), null);
  assert.throws(() => buildOrderId("nope", "abc"));
});

test("PAY-02 a signed settlement for the exact price grants the member that owns the order", () => {
  assert.deepEqual(decideGrant(signed(), opts), {
    action: "grant",
    userId: USER,
    reference: `midtrans:${order}`,
  });
  assert.equal(
    decideGrant(signed({ transaction_status: "capture", fraud_status: "accept" }), opts).action,
    "grant",
  );
});

test("PAY-03 forged, tampered or unsigned notifications never grant", () => {
  assert.deepEqual(decideGrant(signed({ signature_key: "0".repeat(128) }), opts), {
    action: "reject",
    reason: "bad_signature",
  });
  // Changing the amount after signing invalidates the signature.
  const tampered = signed();
  tampered["gross_amount"] = "1.00";
  assert.equal(decideGrant(tampered, opts).action, "reject");
  assert.equal(decideGrant({ order_id: order }, opts).action, "reject");
  assert.equal(
    decideGrant(signed(), { serverKey: "other-key", priceIdr: 149000 }).action,
    "reject",
  );
});

test("PAY-04 unsettled, partial, foreign-currency and unknown orders are acknowledged but ignored", () => {
  for (const status of ["pending", "deny", "expire", "cancel", "refund"])
    assert.deepEqual(decideGrant(signed({ transaction_status: status }), opts), {
      action: "ignore",
      reason: "not_settled",
    });
  assert.equal(
    decideGrant(signed({ transaction_status: "capture", fraud_status: "challenge" }), opts).action,
    "ignore",
  );
  assert.deepEqual(decideGrant(signed({ gross_amount: "1000.00" }), opts), {
    action: "ignore",
    reason: "wrong_amount",
  });
  assert.deepEqual(decideGrant(signed({ currency: "USD" }), opts), {
    action: "ignore",
    reason: "wrong_currency",
  });
  assert.deepEqual(decideGrant(signed({ order_id: "OTHER-123" }), opts), {
    action: "ignore",
    reason: "unknown_order",
  });
});
