import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Landmark, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { AccountDialog } from "@/components/account-dialog";
import { ErrorState, LoadingState } from "@/components/query-state";
import { useAuth, signOut } from "@/lib/auth";
import { useAccounts, friendlyError } from "@/lib/finance";
import { saveProfile, useProfile } from "@/lib/profile";
import { useLanguage } from "@/lib/i18n";
export const Route = createFileRoute("/app/onboarding")({ component: Onboarding });
function Onboarding() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const accounts = useAccounts(user?.id),
    profile = useProfile(user?.id);
  const q = useQueryClient(),
    navigate = useNavigate();
  const [open, setOpen] = useState(false),
    [saving, setSaving] = useState(false);
  async function finish() {
    setSaving(true);
    try {
      await saveProfile(profile.data?.full_name || t("obFallbackName"), true);
      await q.invalidateQueries({ queryKey: ["profile", user?.id] });
      await navigate({ to: "/app", replace: true });
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="onboarding-page">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between p-5 sm:p-8">
        <Logo />
        <Button
          variant="ghost"
          onClick={() => void signOut().catch(() => toast.error(t("obSignOutFail")))}
        >
          {t("navSignOut")}
        </Button>
      </header>
      <main className="mx-auto grid w-full max-w-5xl gap-10 px-5 py-8 md:grid-cols-2 md:items-center md:py-20">
        <div>
          <p className="eyebrow mb-4">{t("obEyebrow")}</p>
          <h1 className="display-title">
            {t("obTitleA")}
            <br />
            <span className="text-brand">{t("obTitleB")}</span>
          </h1>
          <p className="mt-5 max-w-md text-muted-foreground">{t("obBody")}</p>
          <ol className="mt-8 space-y-5">
            {[
              ["01", t("obStep1"), t("obStep1Copy")],
              ["02", t("obStep2"), t("obStep2Copy")],
              ["03", t("obStep3"), t("obStep3Copy")],
            ].map(([n, title, copy]) => (
              <li key={n} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border font-semibold text-brand">
                  {n}
                </span>
                <span>
                  <strong className="block text-sm">{title}</strong>
                  <span className="text-sm text-muted-foreground">{copy}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <section className="card-surface relative p-6 sm:p-9">
          <span className="icon-tile mb-6 bg-tint text-brand">
            <Landmark size={27} />
          </span>
          <span className="absolute right-7 top-7 rounded-full bg-muted px-3 py-1 text-xs font-medium">
            {t("obStepBadge")}
          </span>
          <h2 className="text-2xl font-bold tracking-tight">{t("obCardTitle")}</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t("obCardBody")}</p>
          {accounts.isError ? (
            <ErrorState retry={() => void accounts.refetch()} />
          ) : accounts.isPending ? (
            <LoadingState />
          ) : (
            <div className="mt-7">
              {accounts.data.length > 0 ? (
                <>
                  <p className="mb-4 flex items-center gap-2 text-sm text-brand">
                    <Check size={18} />
                    {t("obReady")}
                  </p>
                  <Button
                    className="h-12 w-full"
                    loading={saving}
                    disabled={saving}
                    onClick={() => void finish()}
                  >
                    {t("obGoOverview")}
                    <ArrowRight size={17} />
                  </Button>
                </>
              ) : (
                <Button className="h-12 w-full" onClick={() => setOpen(true)}>
                  {t("obAddFirst")}
                  <ArrowRight size={17} />
                </Button>
              )}
            </div>
          )}
          <p className="mt-5 flex gap-2 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheck size={17} className="shrink-0" />
            {t("obManualNote")}
          </p>
        </section>
      </main>
      <AccountDialog open={open} onOpenChange={setOpen} onSaved={finish} />
    </div>
  );
}
