// Creates a Midtrans Snap transaction for the signed-in member and returns the hosted
// payment page URL. The order id embeds the member id so the verified webhook can grant Pro.
//
// Required secrets:
//   MIDTRANS_SERVER_KEY       The Midtrans "Server Key" from the merchant dashboard.
//   PRO_PRICE_IDR             Integer IDR; must match the webhook's expected amount exactly.
//   APP_URL                   Base https origin the member returns to after paying (e.g.
//                             https://maylis.app). Must be one of ALLOWED_ORIGINS.
//   ALLOWED_ORIGINS           Comma-separated https origins allowed to call this endpoint
//                             (production domain, preview domains, and the local dev host).
//                             Browsers with an origin outside this list get no CORS headers.
//   MIDTRANS_IS_PRODUCTION    Set to "true" after sandbox verification; default is sandbox.
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildOrderId, matchOrigin, nextNonce, parseOriginAllowlist } from "../_shared/payments.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

function corsHeaders(matched: string | null): Record<string, string> {
  // Only an allowlisted caller sees CORS headers; any other origin triggers the browser's
  // same-origin block without this endpoint echoing a wildcard back.
  if (!matched) return {};
  return {
    "access-control-allow-origin": matched,
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-max-age": "600",
    vary: "Origin",
  };
}

const json = (status: number, body: Record<string, unknown>, cors: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "content-type": "application/json" },
  });

Deno.serve(async (request) => {
  const allowlist = parseOriginAllowlist(Deno.env.get("ALLOWED_ORIGINS"));
  const matched = matchOrigin(request.headers.get("origin"), allowlist);
  const cors = corsHeaders(matched);

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" }, cors);

  // Reject every cross-origin POST that is not on the allowlist. A direct same-origin call
  // (no Origin header) still works for curl/testing but not for a hostile browser page.
  const origin = request.headers.get("origin");
  if (origin && !matched) return json(403, { error: "origin_not_allowed" }, cors);

  const serverKey = Deno.env.get("MIDTRANS_SERVER_KEY");
  const price = Number(Deno.env.get("PRO_PRICE_IDR"));
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const appUrl = Deno.env.get("APP_URL");
  if (!serverKey || !Number.isInteger(price) || price <= 0 || !url || !anonKey)
    return json(500, { error: "not_configured" }, cors);
  if (!appUrl || !/^https:\/\/[^/]+/.test(appUrl))
    return json(500, { error: "not_configured" }, cors);

  const authorization = request.headers.get("authorization") ?? "";
  const supabase = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "unauthenticated" }, cors);
  const user = userData.user;

  // RLS lets a member read only their own profile row.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("plan,access_status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError || !profile) return json(500, { error: "profile_unavailable" }, cors);
  if (profile.access_status !== "active") return json(403, { error: "access_not_active" }, cors);
  if (profile.plan === "pro") return json(409, { error: "already_pro" }, cors);

  const orderId = buildOrderId(user.id, nextNonce());
  const host =
    Deno.env.get("MIDTRANS_IS_PRODUCTION") === "true"
      ? "app.midtrans.com"
      : "app.sandbox.midtrans.com";
  const finishUrl = `${appUrl.replace(/\/$/, "")}/app/settings?paid=1`;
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
      // Return to the member's own Settings page, not the global dashboard default which may
      // be stale or belong to another environment.
      callbacks: { finish: finishUrl, error: finishUrl, pending: finishUrl },
    }),
  });
  if (!response.ok) return json(502, { error: "provider_unavailable" }, cors);
  const result = (await response.json()) as { redirect_url?: unknown };
  if (typeof result.redirect_url !== "string")
    return json(502, { error: "provider_unavailable" }, cors);
  // Only accept an https payment URL the browser can follow directly.
  try {
    const parsed = new URL(result.redirect_url);
    if (parsed.protocol !== "https:") return json(502, { error: "provider_unavailable" }, cors);
  } catch {
    return json(502, { error: "provider_unavailable" }, cors);
  }
  return json(200, { redirect_url: result.redirect_url }, cors);
});
