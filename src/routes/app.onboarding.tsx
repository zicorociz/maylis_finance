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
export const Route = createFileRoute("/app/onboarding")({ component: Onboarding });
function Onboarding() {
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
      await saveProfile(profile.data?.full_name || "Maylis member", true);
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
          onClick={() => void signOut().catch(() => toast.error("Please try signing out again."))}
        >
          Sign out
        </Button>
      </header>
      <main className="mx-auto grid w-full max-w-5xl gap-10 px-5 py-8 md:grid-cols-2 md:items-center md:py-20">
        <div>
          <p className="eyebrow mb-4">A LITTLE CLARITY STARTS HERE</p>
          <h1 className="display-title">
            Make room for
            <br />
            <span className="text-primary">money confidence.</span>
          </h1>
          <p className="mt-5 max-w-md text-muted-foreground">
            Your bank, your e-wallet, your pocket cash. Bring them together with one simple first
            step.
          </p>
          <ol className="mt-8 space-y-5">
            {[
              ["01", "Add your first account", "Start with the money you already have."],
              ["02", "Record a little, learn a lot", "Log income, expenses and transfers."],
              ["03", "See your whole picture", "Know what changed and where it went."],
            ].map(([n, title, copy]) => (
              <li key={n} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border font-semibold text-primary">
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
          <span className="icon-tile mb-6 bg-primary/10 text-primary">
            <Landmark size={27} />
          </span>
          <span className="absolute right-7 top-7 rounded-full bg-muted px-3 py-1 text-xs font-medium">
            Step 1 of 1
          </span>
          <h2 className="text-2xl font-extrabold tracking-tight">A home for your money</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Name an account and enter its opening balance. No bank login, account number or card
            details needed.
          </p>
          {accounts.isError ? (
            <ErrorState retry={() => void accounts.refetch()} />
          ) : accounts.isPending ? (
            <LoadingState />
          ) : (
            <div className="mt-7">
              {accounts.data.length > 0 ? (
                <>
                  <p className="mb-4 flex items-center gap-2 text-sm text-primary">
                    <Check size={18} />
                    Your first account is ready.
                  </p>
                  <Button className="h-12 w-full" disabled={saving} onClick={() => void finish()}>
                    Go to my overview
                    <ArrowRight size={17} />
                  </Button>
                </>
              ) : (
                <Button className="h-12 w-full" onClick={() => setOpen(true)}>
                  Add my first account
                  <ArrowRight size={17} />
                </Button>
              )}
            </div>
          )}
          <p className="mt-5 flex gap-2 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheck size={17} className="shrink-0" />
            This is a manual tracker. Interest and fees are recorded by you.
          </p>
        </section>
      </main>
      <AccountDialog open={open} onOpenChange={setOpen} onSaved={finish} />
    </div>
  );
}
