import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
export type Profile = Tables<"profiles">;
export function profileQueryOptions(userId: string | undefined) {
  return {
    queryKey: ["profile", userId] as const,
    enabled: Boolean(userId),
    refetchInterval: 60_000,
    retry: 1,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Profile | null> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("user_id", userId!)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  };
}
export function useProfile(userId: string | undefined) {
  return useQuery(profileQueryOptions(userId));
}
export async function saveProfile(name: string, complete = false) {
  const { error } = await supabase.rpc("save_profile", {
    p_full_name: name,
    p_complete_onboarding: complete,
  });
  if (error) throw error;
}
export async function completeOnboarding(_userId: string, name = "Maylis member") {
  await saveProfile(name, true);
}

export const FREE_ACCOUNT_LIMIT = 3;
/** The server decides the plan (profiles.plan, writable only by the trusted payment path);
 * the UI uses this only to explain limits, never to enforce them. */
export function isPro(profile: Profile | null | undefined): boolean {
  return profile?.plan === "pro";
}
