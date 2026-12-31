import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signInWithEmail, useAuth } from "@/lib/auth";
import { useLanguage } from "@/lib/i18n";

export const Route = createFileRoute("/login")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Log in — Maylis Finance" },
      { name: "description", content: "Log in to Maylis Finance to see where all your money is." },
      { property: "og:title", content: "Log in — Maylis Finance" },
      { property: "og:description", content: "Log in to your Maylis Finance account." },
    ],
  }),
  component: LoginPage,
});

function LoginPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { session, loading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (!loading && session) navigate({ to: "/app", replace: true });
  }, [loading, session, navigate]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || loading) return;
    setFormError("");
    setSubmitting(true);
    const { error } = await signInWithEmail(email.trim(), password).catch(() => ({
      error: new Error("Connection unavailable"),
    }));
    setSubmitting(false);
    if (error) {
      setFormError(t("authRequestFail"));
      return;
    }
    toast.success(t("loginWelcome"));
    navigate({ to: "/app", replace: true });
  }

  return (
    <AuthLayout
      title={t("loginTitle")}
      description={t("loginDesc")}
      footer={
        <>
          {t("loginNoAccount")}{" "}
          <Link to="/register" className="link-line font-bold text-foreground">
            {t("loginCreate")}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-5">
        {formError && (
          <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">
            {formError}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="email">{t("authEmail")}</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            disabled={loading}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("authEmailPlaceholder")}
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t("authPassword")}</Label>
            <Link
              to="/forgot-password"
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              {t("loginForgot")}
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            disabled={loading}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <Button
          type="submit"
          className="w-full"
          loading={submitting}
          disabled={submitting || loading}
        >
          {submitting ? t("loginSubmitting") : t("loginSubmit")}
        </Button>
      </form>
    </AuthLayout>
  );
}
