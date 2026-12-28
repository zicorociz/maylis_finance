import { useEffect } from "react";
import {
  createFileRoute,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { useAuth, signOut } from "@/lib/auth";
import { useProfile } from "@/lib/profile";
import { PrivacyProvider } from "@/lib/privacy";
import { ErrorState, LoadingState } from "@/components/query-state";
import { Logo } from "@/components/logo";
import { Clock3, Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { postDueFees, skipFeePosting } from "@/lib/finance";
import { refreshMoneyQueries } from "@/lib/cache";
import { useLanguage } from "@/lib/i18n";
import { formatIDR } from "@/lib/money";
export const Route = createFileRoute("/app")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      if (error.status === 401 || error.status === 403 || error.name === "AuthSessionMissingError")
        throw redirect({ to: "/login" });
      throw new Error("Your session could not be verified. Check your connection and try again.");
    }
    if (!data.user) throw redirect({ to: "/login" });
    return { user: data.user };
  },
  component: AppLayout,
});
function AppLayout() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const profile = useProfile(auth.user?.id);
  const data = profile.data;
  const active = data?.access_status === "active";
  const onboard = path === "/app/onboarding";
  useEffect(() => {
    if (!auth.loading && !auth.user) void navigate({ to: "/login", replace: true });
    if (!active || !data) return;
    if (!data.onboarding_completed && !onboard)
      void navigate({ to: "/app/onboarding", replace: true });
    if (data.onboarding_completed && onboard) void navigate({ to: "/app", replace: true });
  }, [auth.loading, auth.user, active, data, onboard, navigate]);

  // Post due fees once per session, after onboarding is complete
  useEffect(() => {
    if (!active || !data?.onboarding_completed || !auth.user) return;
    const key = "maylis.fees_v1." + auth.user.id;
    if (typeof window !== "undefined" && sessionStorage.getItem(key)) return;
    if (typeof window !== "undefined") sessionStorage.setItem(key, "1");
    postDueFees()
      .then((result) => {
        void refreshMoneyQueries(queryClient);
        result.posted.forEach((item) => {
          toast.success(`${item.label} — ${item.accountName}`, {
            description: t("feeToastPosted", { amount: formatIDR(item.amount) }),
          });
        });
        result.needs_attention.forEach((item) => {
          toast.warning(t("feeToastShort", { name: `${item.label} — ${item.accountName}` }), {
            description: t("feeToastShortBody", { amount: formatIDR(item.amount) }),
            action: {
              label: t("feeToastFree"),
              onClick: () => {
                void skipFeePosting(item.scheduleId, item.period).then(() =>
                  refreshMoneyQueries(queryClient),
                );
              },
            },
          });
        });
      })
      .catch(() => {
        // Fee posting errors are non-critical; silently skip
      });
    // Runs once per session; a language change must not start it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, data?.onboarding_completed, auth.user, queryClient]);
  async function logout() {
    try {
      await signOut();
      await navigate({ to: "/login", replace: true });
    } catch {
      toast.error(t("navSignOutFail"));
    }
  }
  if (auth.error)
    return (
      <div className="gate-page">
        <ErrorState
          title={t("gateSession")}
          message={auth.error}
          retry={() => window.location.reload()}
        />
      </div>
    );
  if (auth.loading || profile.isPending)
    return (
      <div className="gate-page">
        <LoadingState />
      </div>
    );
  if (profile.isError)
    return (
      <div className="gate-page">
        <ErrorState
          title={t("gateProfile")}
          message={t("gateProfileBody")}
          retry={() => void profile.refetch()}
        />
        <Button variant="ghost" onClick={() => void logout()}>
          {t("navSignOut")}
        </Button>
      </div>
    );
  if (!data || !active) {
    const support = import.meta.env["VITE_SUPPORT_EMAIL"];
    return (
      <div className="gate-page">
        <Logo />
        <section className="card-surface mt-8 space-y-5 p-7 sm:p-10">
          <span className="icon-tile bg-tint text-brand">
            <Clock3 />
          </span>
          <p className="eyebrow">{t("gateEyebrow")}</p>
          <h1 className="text-3xl font-bold tracking-tight">
            {!data
              ? t("gateMissing")
              : data.access_status === "pending"
                ? t("gatePending")
                : t("gatePaused")}
          </h1>
          <p className="text-muted-foreground">{!data ? t("gateMissingBody") : t("gateBody")}</p>
          <p className="text-sm text-muted-foreground">{t("gateHelp")}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void profile.refetch()} disabled={profile.isFetching}>
              <RefreshCw size={16} />
              {t("gateRefresh")}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(auth.user?.id ?? "").then(
                  () => toast.success(t("gateCopied")),
                  () => toast.error(t("gateCopyFail", { id: auth.user?.id ?? "" })),
                );
              }}
            >
              <Copy size={16} />
              {t("gateCopy")}
            </Button>
          </div>
          {typeof support === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(support) && (
            <a className="text-sm font-semibold text-brand underline" href={`mailto:${support}`}>
              {t("gateSupport")}
            </a>
          )}
          <Button variant="ghost" onClick={() => void logout()}>
            {t("navSignOut")}
          </Button>
        </section>
      </div>
    );
  }
  if (!auth.user)
    return (
      <div className="gate-page">
        <LoadingState />
      </div>
    );
  if (!data.onboarding_completed && !onboard)
    return (
      <div className="gate-page">
        <LoadingState />
      </div>
    );
  return (
    <PrivacyProvider key={auth.user.id} userId={auth.user.id}>
      {onboard ? (
        <Outlet />
      ) : (
        <AppShell>
          <Outlet />
        </AppShell>
      )}
    </PrivacyProvider>
  );
}
