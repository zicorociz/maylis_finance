import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Landmark,
  Layers,
  ReceiptText,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { LanguageToggle, useLanguage } from "@/lib/i18n";
import { useScrolled } from "@/lib/motion";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({ component: Landing });

const FEATURES = [
  { icon: Landmark, title: "landF1", body: "landF1Body" },
  { icon: Layers, title: "landF2", body: "landF2Body" },
  { icon: ReceiptText, title: "landF3", body: "landF3Body" },
] as const;

function Landing() {
  const { t } = useLanguage();
  const { session, loading } = useAuth();
  const scrolled = useScrolled();
  // Returning users with a restored session skip the landing page entirely.
  if (!loading && session) return <Navigate to="/app" replace />;
  return (
    <div className="relative isolate min-h-dvh bg-background text-foreground">
      <div className="ambient" aria-hidden="true" />
      <header className={cn("land-header", scrolled && "is-scrolled")}>
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-8">
          <Logo />
          <div className="flex items-center gap-1">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-12 sm:px-8">
        <div className="grid items-center gap-8 pt-4 md:grid-cols-2 md:gap-14 md:pt-14">
          <div className="page-enter text-center md:order-1 md:text-left">
            <p className="text-sm font-semibold text-brand">{t("landEyebrow")}</p>
            <h1 className="mt-3 text-[2rem] font-bold leading-tight tracking-tight sm:text-5xl">
              {t("landTitle")}
            </h1>
            <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-muted-foreground md:mx-0">
              {t("landBody")}
            </p>
            <div className="mx-auto mt-7 grid max-w-sm gap-3 md:mx-0">
              <Button asChild size="lg" className="h-13 text-base">
                <Link to="/register">
                  {t("landStart")}
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg" className="h-13 text-base">
                <Link to="/login">{t("landLogin")}</Link>
              </Button>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">{t("landNote")}</p>
          </div>
          <Preview />
        </div>
        <ul className="mt-12 grid gap-4 md:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <li key={title} className="card-surface lift p-5">
              <span className="icon-tile bg-tint text-brand">
                <Icon size={20} aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-base font-semibold">{t(title)}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t(body)}</p>
            </li>
          ))}
        </ul>
        <footer className="mt-12 border-t border-border pt-5 text-xs text-muted-foreground">
          Maylis Finance
        </footer>
      </main>
    </div>
  );
}

/** A labelled sample of the home screen, not real data. */
function Preview() {
  const { t } = useLanguage();
  return (
    <figure className="mx-auto w-full max-w-[320px] md:order-2">
      <div
        aria-hidden="true"
        className="float pointer-events-none overflow-hidden rounded-3xl border border-border bg-card shadow-card"
      >
        <div className="home-hero !m-0 !rounded-b-3xl !rounded-t-none !p-5">
          <p className="text-xs font-medium">{t("homeTotal")}</p>
          <p className="mt-1 text-2xl font-bold tracking-tight">Rp10.000.000</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <span className="hero-action !min-h-10 !text-xs">
              <ArrowDownLeft size={15} />
              {t("homeIncome")}
            </span>
            <span className="hero-action !min-h-10 !text-xs">
              <ArrowUpRight size={15} />
              {t("homeExpense")}
            </span>
          </div>
        </div>
        <div className="p-5">
          <p className="text-xs text-muted-foreground">{t("pocketDaily")}</p>
          <p className="mt-0.5 text-xl font-bold tracking-tight">Rp500.000</p>
          <div className="mt-3 flex items-center gap-3 border-t border-border pt-3">
            <span className="flex size-9 items-center justify-center rounded-xl bg-tint text-brand">
              <ArrowLeftRight size={16} />
            </span>
            <span className="flex-1 text-xs font-semibold">BCA → GoPay</span>
            <span className="text-xs font-semibold">Rp100.000</span>
          </div>
        </div>
      </div>
      <figcaption className="mt-2 text-center text-xs text-muted-foreground">
        {t("landPreview")}
      </figcaption>
    </figure>
  );
}
