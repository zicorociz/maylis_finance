import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { clearPrivateState } from "./cache";
import { restorationIsCurrent } from "./auth-state";
type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  error: string | null;
};
const AuthContext = createContext<AuthContextValue>({
  session: null,
  user: null,
  loading: true,
  error: null,
});
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    let mounted = true,
      revision = 0;
    let currentUser: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const apply = (next: Session | null) => {
      if (!mounted) return;
      const id = next?.user.id ?? null;
      if (currentUser !== id) {
        clearPrivateState(queryClient);
        currentUser = id;
      }
      setSession(next);
      setLoading(false);
      setError(null);
    };
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      revision++;
      apply(next);
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (mounted) void router.invalidate();
        }, 0);
      }
      if (event === "TOKEN_REFRESHED")
        void queryClient.invalidateQueries({ queryKey: ["profile", next?.user.id] });
    });
    const initialRevision = revision;
    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (restorationIsCurrent(initialRevision, revision, mounted)) {
          if (error) {
            setError("Your session could not be restored. Please reload and try again.");
            setLoading(false);
          } else apply(data.session);
        }
      })
      .catch(() => {
        if (restorationIsCurrent(initialRevision, revision, mounted)) {
          setLoading(false);
          setError("Your session could not be restored. Please reload and try again.");
        }
      });
    return () => {
      mounted = false;
      clearTimeout(timer);
      data.subscription.unsubscribe();
    };
  }, [queryClient, router]);
  const value = useMemo(
    () => ({ session, user: session?.user ?? null, loading, error }),
    [session, loading, error],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  return useContext(AuthContext);
}
export async function signUpWithEmail(email: string, password: string, fullName: string) {
  return supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${window.location.origin}/app`, data: { full_name: fullName } },
  });
}
export async function verifySignupOtp(email: string, token: string) {
  return supabase.auth.verifyOtp({ email, token, type: "signup" });
}
export async function resendSignupCode(email: string) {
  return supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: `${window.location.origin}/app` },
  });
}
export async function signInWithEmail(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password });
}
export async function sendPasswordReset(email: string) {
  return supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/reset-password`,
  });
}
export async function updatePassword(password: string) {
  return supabase.auth.updateUser({ password });
}
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error("We could not confirm sign-out. Please try again.");
}
