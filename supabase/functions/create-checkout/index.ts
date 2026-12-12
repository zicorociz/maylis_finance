// Creates a Midtrans Snap transaction for the signed-in member and returns the hosted
// payment page URL. The order id embeds the member id so the verified webhook can grant Pro.
// Required secrets: MIDTRANS_SERVER_KEY, PRO_PRICE_IDR; optional MIDTRANS_IS_PRODUCTION=true.
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildOrderId } from "../_shared/payments.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "content-type": "application/json" },
  });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" });
  const serverKey = Deno.env.get("MIDTRANS_SERVER_KEY");
  const price = Number(Deno.env.get("PRO_PRICE_IDR"));
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!serverKey || !Number.isInteger(price) || price <= 0 || !url || !anonKey)
    return json(500, { error: "not_configured" });

  const authorization = request.headers.get("authorization") ?? "";
  const supabase = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "unauthenticated" });
  const user = userData.user;

  // RLS lets a member read only their own profile row.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("plan,access_status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError || !profile) return json(500, { error: "profile_unavailable" });
  if (profile.access_status !== "active") return json(403, { error: "access_not_active" });
  if (profile.plan === "pro") return json(409, { error: "already_pro" });

  const orderId = buildOrderId(user.id, Date.now().toString(36).slice(-9));
  const host =
    Deno.env.get("MIDTRANS_IS_PRODUCTION") === "true"
      ? "app.midtrans.com"
      : "app.sandbox.midtrans.com";
  const response = await fetch(`https://${host}/snap/v1/transactions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: `Basic ${btoa(`${serverKey}:`)}`,
    },
    body: JSON.stringify({
      transaction_details: { order_id: orderId, gross_amount: price },
      item_details: [
        { id: "maylis-lifetime-pro", price, quantity: 1, name: "Maylis Lifetime Pro" },
      ],
      customer_details: user.email ? { email: user.email } : undefined,
    }),
  });
  if (!response.ok) return json(502, { error: "provider_unavailable" });
  const result = (await response.json()) as { redirect_url?: unknown };
  if (typeof result.redirect_url !== "string") return json(502, { error: "provider_unavailable" });
  return json(200, { redirect_url: result.redirect_url });
});
