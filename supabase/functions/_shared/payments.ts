// Pure, dependency-free payment helpers shared by the Edge Functions and the unit tests.
// Provider: Midtrans (Snap + HTTP notification). Nothing here talks to the network.
//
// The crypto path uses the Web Crypto API (crypto.subtle.digest), which Deno, Node ≥20 and
// browsers all implement natively, so no node:crypto / node:buffer polyfill is required to
// run on the Supabase Edge runtime.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPACT_UUID = /^[0-9a-f]{32}$/;
const NONCE = /^[0-9a-f]{12}$/;

function compact(userId: string): string {
  return userId.toLowerCase().replace(/-/g, "");
}

function expand(compact: string): string {
  // Reverse of compact(): insert the four hyphens back so the result looks like a PostgreSQL uuid.
  return (
    compact.slice(0, 8) +
    "-" +
    compact.slice(8, 12) +
    "-" +
    compact.slice(12, 16) +
    "-" +
    compact.slice(16, 20) +
    "-" +
    compact.slice(20, 32)
  );
}

/** Midtrans caps order_id at 50 characters: "MAY-" (4) + compact uuid (32) + "-" (1) + nonce
 * (12) = 49. Using the uuid with hyphens plus a 12-char nonce would be 53 and gets rejected. */
export function buildOrderId(userId: string, nonce: string): string {
  if (!UUID.test(userId)) throw new Error("Invalid user id");
  if (!NONCE.test(nonce)) throw new Error("Invalid nonce");
  return `MAY-${compact(userId)}-${nonce}`;
}

/** Collision-resistant nonce (12 lowercase hex characters) from the platform's secure RNG.
 * Prefer crypto.randomUUID over Math.random — a double-click two milliseconds apart must
 * never produce the same order id. 12 hex chars = 48 bits ≈ one collision per 10^7 orders. */
export function nextNonce(): string {
  const uuid = crypto.randomUUID().replace(/-/g, "");
  return uuid.slice(0, 12);
}

export function parseOrderId(orderId: unknown): string | null {
  if (typeof orderId !== "string") return null;
  const match = /^MAY-([0-9a-f]{32})-[0-9a-f]{12}$/.exec(orderId);
  if (!match || !COMPACT_UUID.test(match[1] ?? "")) return null;
  return expand(match[1] as string);
}

const HEX = "0123456789abcdef";
function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    const hi = HEX[b >> 4]!;
    const lo = HEX[b & 0x0f]!;
    out += hi + lo;
  }
  return out;
}

export async function midtransSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  serverKey: string,
): Promise<string> {
  const payload = `${orderId}${statusCode}${grossAmount}${serverKey}`;
  const buf = await crypto.subtle.digest("SHA-512", new TextEncoder().encode(payload));
  return toHex(new Uint8Array(buf));
}

/** Constant-time comparison of two hex strings. Length is public, so only the content pass
 * runs under the equal-time guarantee. */
export function signatureMatches(expected: string, received: unknown): boolean {
  if (typeof received !== "string" || received.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    const a = expected.charCodeAt(i);
    const b = received.charCodeAt(i);
    diff |= a ^ b;
  }
  return diff === 0;
}

export type Notification = Record<string, unknown>;
export type GrantDecision =
  | { action: "grant"; userId: string; reference: string }
  | {
      action: "ignore";
      reason:
        | "not_settled"
        | "wrong_amount"
        | "wrong_currency"
        | "unknown_order"
        | "bad_signature"
        | "bad_payload";
    };

/** Decides what a Midtrans notification means. Only a correctly signed, settled payment for
 * exactly the configured price and an order id we created can ever produce a grant.
 *
 * Any suspicious payload (bad payload, bad signature, wrong amount or currency, unknown
 * order) is quietly ignored with a 200 so a probing attacker gains no information about which
 * fields they got wrong. The webhook endpoint still logs an event code for operators. */
export async function decideGrant(
  n: Notification,
  options: { serverKey: string; priceIdr: number },
): Promise<GrantDecision> {
  const orderId = n["order_id"];
  const statusCode = n["status_code"];
  const gross = n["gross_amount"];
  if (typeof orderId !== "string" || typeof statusCode !== "string" || typeof gross !== "string")
    return { action: "ignore", reason: "bad_payload" };
  const expected = await midtransSignature(orderId, statusCode, gross, options.serverKey);
  if (!signatureMatches(expected, n["signature_key"]))
    return { action: "ignore", reason: "bad_signature" };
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

/** Parses a comma-separated allowlist of https origins into a Set. Entries that are not a
 * valid https:// origin are dropped. An empty or missing value returns an empty Set. */
export function parseOriginAllowlist(raw: string | undefined | null): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed);
      if (url.protocol !== "https:") continue;
      out.add(`${url.protocol}//${url.host}`);
    } catch {
      /* silently drop malformed entries */
    }
  }
  return out;
}

/** Normalizes a Request's Origin header against the allowlist. Returns the exact origin
 * string to echo in Access-Control-Allow-Origin, or null when no match. */
export function matchOrigin(origin: string | null, allowlist: Set<string>): string | null {
  if (!origin) return null;
  try {
    const url = new URL(origin);
    const normalized = `${url.protocol}//${url.host}`;
    return allowlist.has(normalized) ? normalized : null;
  } catch {
    return null;
  }
}
