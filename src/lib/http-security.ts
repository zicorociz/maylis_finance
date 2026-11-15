/** Baseline response policy. Strict nonce-based script CSP remains a hosting gate. */
export function secureResponse(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set(
    "Content-Security-Policy",
    "base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
  );
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
/** Application logs contain only an event code and generated reference, never
 * error payloads, request URLs, credentials, profiles or financial records. */
export function logServerFailure(code: "SSR_FAILURE" | "REQUEST_FAILURE"): void {
  console.error(JSON.stringify({ event: code, reference: crypto.randomUUID() }));
}
