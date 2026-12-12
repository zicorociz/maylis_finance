// Pure, dependency-free payment helpers shared by the Edge Functions and the unit tests.
// Provider: Midtrans (Snap + HTTP notification). Nothing here talks to the network.
import { Buffer } from "node:buffer";
import { createHash, timingSafeEqual } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Midtrans order ids are limited to 50 characters: "MAY-" + uuid (36) + "-" + nonce (<=9). */
export function buildOrderId(userId: string, nonce: string): string {
  if (!UUID.test(userId)) throw new Error("Invalid user id");
  if (!/^[a-z0-9]{1,9}$/.test(nonce)) throw new Error("Invalid nonce");
  return `MAY-${userId.toLowerCase()}-${nonce}`;
}

export function parseOrderId(orderId: unknown): string | null {
  if (typeof orderId !== "string") return null;
  const match = /^MAY-([0-9a-f-]{36})-[a-z0-9]{1,9}$/.exec(orderId);
  return match && UUID.test(match[1] ?? "") ? (match[1] as string) : null;
}

export function midtransSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  serverKey: string,
): string {
  return createHash("sha512")
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest("hex");
}

export function signatureMatches(expected: string, received: unknown): boolean {
  if (typeof received !== "string") return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export type Notification = Record<string, unknown>;
export type GrantDecision =
  | { action: "grant"; userId: string; reference: string }
  | {
      action: "ignore";
      reason: "not_settled" | "wrong_amount" | "wrong_currency" | "unknown_order";
    }
  | { action: "reject"; reason: "bad_signature" | "bad_payload" };

/** Decides what a Midtrans notification means. Only a correctly signed, settled payment for
 * exactly the configured price and an order id we created can ever produce a grant. */
export function decideGrant(
  n: Notification,
  options: { serverKey: string; priceIdr: number },
): GrantDecision {
  const orderId = n["order_id"];
  const statusCode = n["status_code"];
  const gross = n["gross_amount"];
  if (typeof orderId !== "string" || typeof statusCode !== "string" || typeof gross !== "string")
    return { action: "reject", reason: "bad_payload" };
  const expected = midtransSignature(orderId, statusCode, gross, options.serverKey);
  if (!signatureMatches(expected, n["signature_key"]))
    return { action: "reject", reason: "bad_signature" };
  const userId = parseOrderId(orderId);
  if (!userId) return { action: "ignore", reason: "unknown_order" };
  const status = n["transaction_status"];
  const settled =
    status === "settlement" || (status === "capture" && n["fraud_status"] === "accept");
  if (!settled || statusCode !== "200") return { action: "ignore", reason: "not_settled" };
  const currency = n["currency"];
  if (currency !== undefined && currency !== "IDR")
    return { action: "ignore", reason: "wrong_currency" };
  if (!/^\d+(\.\d{1,2})?$/.test(gross) || Number(gross) !== options.priceIdr)
    return { action: "ignore", reason: "wrong_amount" };
  return { action: "grant", userId, reference: `midtrans:${orderId}` };
}
