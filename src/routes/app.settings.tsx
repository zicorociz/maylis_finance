import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Download,
  EyeOff,
  Languages,
  SunMoon,
  Sparkles,
  ShieldCheck,
  UserRound,
  LogOut,
  Mail,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ErrorState, LoadingState } from "@/components/query-state";
import { useAuth, signOut, sendPasswordReset } from "@/lib/auth";
import { useProfile, saveProfile, isPro } from "@/lib/profile";
import { ThemeChoice } from "@/components/theme-toggle";
import { UpgradeCard } from "@/components/upgrade-card";
import { useLanguage } from "@/lib/i18n";
import { useInstallPrompt } from "@/lib/pwa";
import { usePrivacy } from "@/lib/privacy";
import { friendlyError } from "@/lib/finance";
export const Route = createFileRoute("/app/settings")({ component: Settings });
function Settings() {
  const { user } = useAuth();
  const { t, lang, setLang } = useLanguage();
  const install = useInstallPrompt();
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
      toast.success(t("setProfileUpdated"));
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
      toast.success(t("setResetSent"));
    } catch {
      toast.error(t("setResetFail"));
    } finally {
      setSending(false);
    }
  }
  if (profile.isError) return <ErrorState retry={() => void profile.refetch()} />;
  if (profile.isPending || !profile.data) return <LoadingState />;
  return (
    <>
      <PageHeader title={t("setTitle")} description={t("setDesc")} />
      <div className="settings-grid">
        <section className="card-surface p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-tint text-brand">
              <UserRound size={20} />
            </span>
            <h2 className="text-lg font-bold tracking-tight">{t("setProfile")}</h2>
          </div>
          <form className="mt-6 space-y-5" onSubmit={save}>
            <div className="space-y-2">
              <Label htmlFor="settings-name">{t("setFullName")}</Label>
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
              <Label htmlFor="settings-email">{t("setEmail")}</Label>
              <Input id="settings-email" value={user?.email ?? ""} readOnly />
              <p className="text-xs text-muted-foreground">{t("setEmailHint")}</p>
            </div>
            <Button type="submit" loading={saving} disabled={saving || !dirty || !name.trim()}>
              {saving ? t("setSaving") : t("setSaveProfile")}
            </Button>
          </form>
        </section>
        <section className="card-surface p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-tint text-brand">
              <EyeOff size={20} />
            </span>
            <h2 className="text-lg font-bold tracking-tight">{t("setPrivacy")}</h2>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4">
            <Label htmlFor="privacy-mode">{t("setHideAmounts")}</Label>
            <Switch id="privacy-mode" checked={hidden} onCheckedChange={toggle} />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {t("setPrivacyBody")}
          </p>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            {t("setPrivacyNote")}
          </p>
        </section>
        <section className="card-surface p-5 sm:p-7" data-testid="theme-section">
          <div className="mb-5 flex items-center gap-3">
            <span className="icon-tile bg-tint text-brand">
              <SunMoon size={20} />
            </span>
            <h2 className="text-lg font-bold tracking-tight">{t("themeTitle")}</h2>
          </div>
          <ThemeChoice />
        </section>
        <section className="card-surface p-5 sm:p-7" data-testid="plan-section">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-tint text-brand">
              <Sparkles size={20} />
            </span>
            <h2 className="text-lg font-bold tracking-tight">{t("settingsPlanTitle")}</h2>
          </div>
          <p
            data-testid="plan-badge"
            className="mt-5 inline-flex rounded-full border border-border bg-card px-3 py-1 text-xs font-bold"
          >
            {isPro(profile.data) ? t("proBadgePro") : t("proBadgeFree")}
          </p>
          {isPro(profile.data) ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("proAlreadyPro")}</p>
          ) : (
            <>
              <UpgradeCard className="mt-4" />
              <p className="mt-3 text-xs text-muted-foreground">{t("proPaidNote")}</p>
            </>
          )}
        </section>
        <section className="card-surface p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-tint text-brand">
              <Languages size={20} />
            </span>
            <h2 className="text-lg font-bold tracking-tight">{t("setLanguage")}</h2>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3" role="group" aria-label={t("setLanguage")}>
            {(["id", "en"] as const).map((code) => (
              <Button
                key={code}
                type="button"
                variant={lang === code ? "default" : "outline"}
                aria-pressed={lang === code}
                className="h-11"
                onClick={() => setLang(code)}
              >
                {code === "id" ? "Bahasa Indonesia" : "English"}
              </Button>
            ))}
          </div>
        </section>
        {!install.installed && (install.canInstall || install.ios) && (
          <section className="card-surface p-5 sm:p-7" data-testid="install-section">
            <div className="flex items-center gap-3">
              <span className="icon-tile bg-tint text-brand">
                <Download size={20} />
              </span>
              <h2 className="text-lg font-bold tracking-tight">{t("installTitle")}</h2>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">{t("installDesc")}</p>
            {install.canInstall ? (
              <Button className="mt-4 h-11" onClick={() => void install.install()}>
                {t("installButton")}
              </Button>
            ) : (
              <p className="mt-4 text-sm font-medium">{t("installIosHint")}</p>
            )}
          </section>
        )}
        <section className="card-surface p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="icon-tile bg-tint text-brand">
              <ShieldCheck size={20} />
            </span>
            <h2 className="text-lg font-bold tracking-tight">{t("setAccountAccess")}</h2>
          </div>
          <dl className="mt-6 space-y-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">{t("setMembership")}</dt>
              <dd className="rounded-full bg-tint px-3 py-1 text-xs font-semibold text-brand">
                {profile.data.access_status}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">{t("setCurrency")}</dt>
              <dd>{t("setCurrencyValue")}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">{t("setTimezone")}</dt>
              <dd>{t("setTimezoneValue")}</dd>
            </div>
          </dl>
          <Button
            className="mt-6"
            variant="outline"
            loading={sending}
            disabled={sending}
            onClick={() => void resetPassword()}
          >
            <Mail size={16} />
            {sending ? t("setSending") : t("setSendReset")}
          </Button>
        </section>
        <section className="card-surface p-5 sm:p-7">
          <p className="eyebrow">{t("setGoodToKnow")}</p>
          <h2 className="mt-2 text-lg font-bold tracking-tight">{t("setTrackerTitle")}</h2>
          <ul className="mt-5 space-y-4 text-sm leading-relaxed text-muted-foreground">
            <li>{t("setTip1")}</li>
            <li>{t("setTip2")}</li>
            <li>{t("setTip3")}</li>
            <li>{t("setTip4")}</li>
          </ul>
        </section>
      </div>
      <Button
        variant="outline"
        className="mt-8"
        onClick={() =>
          void signOut().then(
            () => navigate({ to: "/login", replace: true }),
            () => toast.error(t("setSignOutFail")),
          )
        }
      >
        <LogOut size={16} />
        {t("setSignOut")}
      </Button>
    </>
  );
}
