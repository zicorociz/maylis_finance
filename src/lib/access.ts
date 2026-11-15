import type { Profile } from "./profile";
/** Display gate only. Database RLS and protected RPCs enforce membership.
 * Registration creates pending access. Only trusted server provisioning may
 * activate a member after independently verifying an entitlement.
 */
export type AccessStatus = "active" | "inactive" | "pending";
export function hasAppAccess(profile: Profile | null | undefined): boolean {
  return profile?.access_status === "active";
}
export function accessDeniedMessage(profile: Profile | null | undefined): string {
  if (!profile) return "Your profile is unavailable. Contact support for recovery.";
  return profile.access_status === "pending"
    ? "Your access needs verification by the Maylis team. Contact the seller using your purchase receipt."
    : "Your access is paused. Contact support to restore it.";
}
