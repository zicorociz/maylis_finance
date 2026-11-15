/** Configuration guard, not credential verification. Never ship privileged keys. */
export function assertBrowserKey(key: string): void {
  if (key.startsWith("sb_publishable_")) return;
  let role: unknown;
  try {
    const part = key.split(".")[1];
    if (part)
      role = (JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as { role?: unknown })
        .role;
  } catch {
    /* An invalid public key is rejected below without exposing its value. */
  }
  if (role !== "anon")
    throw new Error("Browser configuration requires a Supabase publishable or legacy anon key.");
}
