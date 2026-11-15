import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { EyeOff, ShieldCheck, UserRound, LogOut, Mail } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ErrorState, LoadingState } from "@/components/query-state";
import { useAuth, signOut, sendPasswordReset } from "@/lib/auth";
import { useProfile, saveProfile } from "@/lib/profile";
import { usePrivacy } from "@/lib/privacy";
import { friendlyError } from "@/lib/finance";
export const Route = createFileRoute("/app/settings")({ component: Settings });
function Settings() {
  const { user } = useAuth();
  const profile = useProfile(user?.id);
  const q = useQueryClient(),
    navigate = useNavigate();
  const { hidden, toggle } = usePrivacy();
  const [name, setName] = useState(""),
    [dirty, setDirty] = useState(false),
    [saving, setSaving] = useState(false),
    [sending, setSending] = useState(false);
  useEffect(() => {
    if (profile.data && !dirty) setName(profile.data.full_name ?? "");
  }, [profile.data, dirty]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await saveProfile(name);
      setDirty(false);
      await q.invalidateQueries({ queryKey: ["profile", user?.id] });
      toast.success("Profile updated");
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }
  async function resetPassword() {
    if (!user?.email) return;
    setSending(true);
    try {
      const { error } = await sendPasswordReset(user.email);
      if (error) throw error;
      toast.success("Check your email for a password reset link.");
    } catch {
      toast.error("The reset email could not be sent. Please try again.");
    } finally {
      setSending(false);
    }
  }
  if (profile.isError) return <ErrorState retry={() => void profile.refetch()} />;
  if (profile.isPending || !profile.data) return <LoadingState />;
  return (
    <>
      <PageHeader
        title="Make it yours."
        description="A few thoughtful settings for your everyday money space."
      />
      <div className="settings-grid">
        <section className="card-surface p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-primary/10 text-primary">
              <UserRound size={20} />
            </span>
            <h2 className="text-lg font-extrabold tracking-tight">Your profile</h2>
          </div>
          <form className="mt-6 space-y-5" onSubmit={save}>
            <div className="space-y-2">
              <Label htmlFor="settings-name">Full name</Label>
              <Input
                id="settings-name"
                value={name}
                maxLength={80}
                required
                onChange={(e) => {
                  setName(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="settings-email">Sign-in email</Label>
              <Input id="settings-email" value={user?.email ?? ""} readOnly />
              <p className="text-xs text-muted-foreground">
                Use your purchase provider’s support channel for an account email change.
              </p>
            </div>
            <Button type="submit" disabled={saving || !dirty || !name.trim()}>
              {saving ? "Saving…" : "Save profile"}
            </Button>
          </form>
        </section>
        <section className="card-surface p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-primary/10 text-primary">
              <EyeOff size={20} />
            </span>
            <h2 className="text-lg font-extrabold tracking-tight">A little more privacy</h2>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4">
            <Label htmlFor="privacy-mode">Hide display amounts</Label>
            <Switch id="privacy-mode" checked={hidden} onCheckedChange={toggle} />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Hide balances, activity amounts, notes and charts across the app on this browser.
            Amounts being entered or edited remain visible.
          </p>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            This is visual privacy. Your session still has access to its financial data; it does not
            encrypt or secure your screen or browser.
          </p>
        </section>
        <section className="card-surface p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-primary/10 text-primary">
              <ShieldCheck size={20} />
            </span>
            <h2 className="text-lg font-extrabold tracking-tight">Account & access</h2>
          </div>
          <dl className="mt-6 space-y-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Membership</dt>
              <dd className="rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                {profile.data.access_status}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Currency</dt>
              <dd>Indonesian rupiah · IDR</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Booking timezone</dt>
              <dd>Jakarta · UTC+7</dd>
            </div>
          </dl>
          <Button
            className="mt-6"
            variant="outline"
            disabled={sending}
            onClick={() => void resetPassword()}
          >
            <Mail size={16} />
            {sending ? "Sending…" : "Send password reset"}
          </Button>
        </section>
        <section className="card-surface p-5 sm:p-7">
          <p className="eyebrow">GOOD TO KNOW</p>
          <h2 className="mt-2 text-lg font-extrabold tracking-tight">A tracker, at your pace.</h2>
          <ul className="mt-5 space-y-4 text-sm leading-relaxed text-muted-foreground">
            <li>
              Record interest and bank fees when they occur. Account rates are reference
              information.
            </li>
            <li>
              Archived accounts remain in total wealth and history. Restore one to add entries.
            </li>
            <li>
              Need help with access? Reply to your purchase receipt or contact the seller where you
              purchased.
            </li>
            <li>Budget planning is not part of this release.</li>
          </ul>
        </section>
      </div>
      <Button
        variant="outline"
        className="mt-8"
        onClick={() =>
          void signOut().then(
            () => navigate({ to: "/login", replace: true }),
            () => toast.error("Sign-out could not be confirmed. Please retry."),
          )
        }
      >
        <LogOut size={16} />
        Sign out
      </Button>
    </>
  );
}
