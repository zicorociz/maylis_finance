import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthProvider } from "../lib/auth";
import { LanguageProvider, useLanguage } from "../lib/i18n";
import { Toaster } from "../components/ui/sonner";
import { startScrollReveal } from "../lib/motion";
import { THEME_SCRIPT } from "../lib/theme";
import { supabase } from "@/integrations/supabase/client";
import { registerServiceWorker } from "../lib/pwa";

// Polyfill agar crypto.randomUUID() tetap jalan saat diakses lewat IP Wi-Fi (HTTP)
if (
  typeof window !== "undefined" &&
  typeof window.crypto !== "undefined" &&
  typeof window.crypto.randomUUID !== "function"
) {
  window.crypto.randomUUID = function () {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    }) as `${string}-${string}-${string}-${string}-${string}`;
  };
}

function NotFoundComponent() {
  const { t } = useLanguage();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground tracking-tight">404</h1>
        <h2 className="mt-4 text-xl font-bold text-foreground tracking-tight">
          {t("pageNotFound")}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("pageNotFoundDesc")}</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-xl border border-border bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground press shadow-card"
          >
            {t("goHome")}
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  const { t } = useLanguage();
  useEffect(() => {
    if (import.meta.env.DEV)
      reportLovableError(new Error("Page render failed"), {
        boundary: "tanstack_root_error_component",
      });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-bold tracking-tight text-foreground">{t("pageDidntLoad")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("somethingWentWrong")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-xl border border-border bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground press shadow-card"
          >
            {t("tryAgain")}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center px-2 py-3 text-sm font-bold text-foreground"
          >
            {t("goHome")}
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Maylis Finance — Know where all your money is" },
      {
        name: "description",
        content: "Track bank accounts, e-wallets and cash in one calm place.",
      },
      { property: "og:title", content: "Maylis Finance" },
      { property: "og:description", content: "Know where all your money is." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Maylis" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/** Appears only when a page takes a moment to open. */
function RouteProgress() {
  const pending = useRouterState({ select: (s) => s.status === "pending" });
  return pending ? <div className="route-progress" aria-hidden="true" /> : null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(() => registerServiceWorker(), []);
  useEffect(() => startScrollReveal(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <AuthProvider>
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <RouteProgress />
          <Outlet />
          <Toaster position="top-center" richColors />
        </AuthProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}
