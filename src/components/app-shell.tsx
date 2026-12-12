import { useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  LayoutGrid,
  ArrowLeftRight,
  Wallet,
  Settings,
  Plus,
  LogOut,
  Eye,
  EyeOff,
  ArrowUpRight,
} from "lucide-react";
import { toast } from "sonner";
import { Logo } from "./logo";
import { Button } from "./ui/button";
import { EntryDialog } from "./entry-dialog";
import { cn } from "@/lib/utils";
import { signOut, useAuth } from "@/lib/auth";
import { useProfile } from "@/lib/profile";
import { usePrivacy } from "@/lib/privacy";
import { useLanguage, type TranslationKey } from "@/lib/i18n";
const NAV = [
  { to: "/app", label: "navOverview", icon: LayoutGrid },
  { to: "/app/accounts", label: "navAccounts", icon: Wallet },
  { to: "/app/transactions", label: "navActivity", icon: ArrowLeftRight },
  { to: "/app/settings", label: "navSettings", icon: Settings },
] as const satisfies readonly { to: string; label: TranslationKey; icon: unknown }[];
export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [noteA = "", noteB = ""] = t("navNoteTitle").split("\n");
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { user } = useAuth();
  const profile = useProfile(user?.id);
  const [open, setOpen] = useState(false),
    [leaving, setLeaving] = useState(false);
  const { hidden, toggle } = usePrivacy();
  const active = (to: string) =>
    to === "/app" ? path === "/app" || path === "/app/" : path.startsWith(to);
  async function logout() {
    if (leaving) return;
    setLeaving(true);
    try {
      await signOut();
      await navigate({ to: "/login", replace: true });
    } catch {
      toast.error(t("navSignOutFail"));
    } finally {
      setLeaving(false);
    }
  }
  const initial = (profile.data?.full_name || user?.email || "M").charAt(0).toUpperCase();
  return (
    <div className="app-frame">
      <a href="#main-content" className="skip-link">
        {t("navSkip")}
      </a>
      <aside className="app-sidebar">
        <Logo to="/app" />
        <p className="eyebrow mt-12 px-3">{t("navYourSpace")}</p>
        <nav aria-label={t("navMain")} className="mt-3 space-y-2">
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active(item.to) ? "page" : undefined}
              className={cn("nav-item", active(item.to) && "is-active")}
            >
              <item.icon size={19} />
              {t(item.label)}
              {active(item.to) && <span className="ml-auto size-1.5 rounded-full bg-current" />}
            </Link>
          ))}
        </nav>
        <div className="sidebar-note">
          <span className="mb-3 flex size-9 items-center justify-center rounded-full bg-white/60">
            <ArrowUpRight size={19} />
          </span>
          <p className="text-sm font-semibold">
            {noteA}
            <br />
            {noteB}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t("navNoteBody")}</p>
        </div>
        <Button className="mb-4 w-full" onClick={() => setOpen(true)}>
          <Plus size={17} />
          {t("navAddEntry")}
        </Button>
        <button
          className="nav-item !text-muted-foreground"
          disabled={leaving}
          onClick={() => void logout()}
        >
          <LogOut size={18} />
          {leaving ? t("navSigningOut") : t("navSignOut")}
        </button>
        <p className="mt-5 px-3 text-[10px] tracking-widest text-muted-foreground">
          {t("navBrandFoot")}
        </p>
      </aside>
      <div className="app-workspace">
        <header className="app-topbar">
          <div className="lg:hidden">
            <Logo to="/app" />
          </div>
          <p className="hidden text-xs text-muted-foreground lg:block">{t("navTagline")}</p>
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggle}
              aria-label={hidden ? t("navShowAmounts") : t("navHideAmounts")}
              title={hidden ? t("navShowAmounts") : t("navHideAmounts")}
            >
              {hidden ? <EyeOff size={19} /> : <Eye size={19} />}
            </Button>
            <span className="user-avatar" aria-label={t("navProfile")}>
              {initial}
            </span>
          </div>
        </header>
        <main id="main-content" className="app-main" tabIndex={-1}>
          {children}
          <footer className="app-footer">
            {t("navFooter")}
            <span>{t("navFooterRight")}</span>
          </footer>
        </main>
      </div>
      <nav aria-label={t("navMobile")} className="mobile-nav">
        {NAV.slice(0, 2).map((item) => (
          <Link
            key={item.to}
            to={item.to}
            aria-current={active(item.to) ? "page" : undefined}
            className={cn("mobile-nav-item", active(item.to) && "is-active")}
          >
            <item.icon size={21} />
            <span>{t(item.label)}</span>
          </Link>
        ))}
        <button className="mobile-add" aria-label={t("navAddEntry")} onClick={() => setOpen(true)}>
          <span>
            <Plus size={24} />
          </span>
          <small>{t("navAddShort")}</small>
        </button>
        {NAV.slice(2).map((item) => (
          <Link
            key={item.to}
            to={item.to}
            aria-current={active(item.to) ? "page" : undefined}
            className={cn("mobile-nav-item", active(item.to) && "is-active")}
          >
            <item.icon size={21} />
            <span>{t(item.label)}</span>
          </Link>
        ))}
      </nav>
      <EntryDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-6 min-w-0">
      <h1 className="page-title">{title}</h1>
      {description && (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
      )}
    </div>
  );
}
