// Midtrans HTTP notification -> public.grant_pro. Deployed with verify_jwt = false because the
// caller is the payment provider; authenticity comes from the SHA-512 signature_key
// (SHA512(order_id + status_code + gross_amount + ServerKey)).
//
// Required secrets:
//   MIDTRANS_SERVER_KEY   The Midtrans "Server Key" from the merchant dashboard. Midtrans
//                         derives the signature_key from this value; there is NO separate
//                         "signature key" in Midtrans — do not create a second variable.
//   PRO_PRICE_IDR         The exact integer Rupiah price of a Lifetime Pro license.
//   SUPABASE_URL          Provided by the Edge runtime.
//   SUPABASE_SERVICE_ROLE_KEY  Provided by the Edge runtime.
import { createClient } from "npm:@supabase/supabase-js@2";
import { decideGrant } from "../_shared/payments.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (request) => {
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
  const serverKey = Deno.env.get("MIDTRANS_SIGNATURE_KEY") ?? Deno.env.get("MIDTRANS_SERVER_KEY");
  const price = Number(Deno.env.get("PRO_PRICE_IDR"));
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serverKey || !Number.isInteger(price) || price <= 0 || !url || !serviceKey)
    return json(500, { error: "not_configured" });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    // A probing attacker that cannot parse their own JSON gets the same acknowledgement as an
    // ignored valid payload: no information on why their request was rejected.
    return json(200, { status: "ignored", reason: "bad_payload" });
  }
  if (typeof body !== "object" || body === null)
    return json(200, { status: "ignored", reason: "bad_payload" });

  const decision = await decideGrant(body as Record<string, unknown>, {
    serverKey,
    priceIdr: price,
  });
  if (decision.action === "ignore")
    return json(200, { status: "ignored", reason: decision.reason });

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { error } = await supabase.rpc("grant_pro", {
    p_user_id: decision.userId,
    p_reference: decision.reference,
    p_source: "payment",
  });
  // A failure must not be acknowledged: Midtrans retries, and grant_pro is idempotent per reference.
  if (error) return json(500, { error: "grant_failed" });
  return json(200, { status: "granted" });
});
