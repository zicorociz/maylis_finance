// Midtrans HTTP notification -> public.grant_pro. Deployed with verify_jwt = false because the
// caller is the payment provider; authenticity comes from the SHA-512 signature_key.
// Required secrets: MIDTRANS_SERVER_KEY, PRO_PRICE_IDR. SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime and never leave the server.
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
    return json(400, { error: "bad_payload" });
  }
  if (typeof body !== "object" || body === null) return json(400, { error: "bad_payload" });

  const decision = decideGrant(body as Record<string, unknown>, { serverKey, priceIdr: price });
  if (decision.action === "reject")
    return json(decision.reason === "bad_signature" ? 401 : 400, { error: decision.reason });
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
