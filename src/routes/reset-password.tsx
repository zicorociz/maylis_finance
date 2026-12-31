import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updatePassword, useAuth } from "@/lib/auth";
import { useLanguage } from "@/lib/i18n";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Set a new password — Maylis Finance" },
      { name: "description", content: "Choose a new password for your Maylis Finance account." },
      { property: "og:title", content: "Set a new password — Maylis Finance" },
      { property: "og:description", content: "Choose a new password for your account." },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { session, loading, error: sessionError } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    if (loading || !session) return;
    if (password.length < 8) {
      toast.error(t("resetTooShort"));
      return;
    }
    if (password !== confirm) {
      toast.error(t("resetMismatch"));
      return;
    }
    setSubmitting(true);
    const { error } = await updatePassword(password).catch(() => ({
      error: new Error("Connection unavailable"),
    }));
    setSubmitting(false);
    if (error) {
      setFormError(t("authRequestFail"));
      return;
    }
    toast.success(t("resetDone"));
    navigate({ to: "/app", replace: true });
  }

  if (sessionError)
    return (
      <AuthLayout title={t("resetSessionTitle")} description={sessionError}>
        <Button onClick={() => window.location.reload()}>{t("tryAgain")}</Button>
      </AuthLayout>
    );
  if (!loading && !session) {
    return (
      <AuthLayout title={t("resetExpiredTitle")} description={t("resetExpiredDesc")}>
        <Button className="w-full" asChild>
          <Link to="/forgot-password">{t("resetRequestNew")}</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t("resetTitle")} description={t("resetDesc")}>
      <form onSubmit={onSubmit} className="space-y-5">
        {formError && (
          <p role="alert" className="rounded-xl bg-danger/10 p-3 text-sm text-danger">
            {formError}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="password">{t("resetNew")}</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">{t("resetConfirm")}</Label>
          <Input
            id="confirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        <Button
          type="submit"
          className="w-full"
          loading={submitting}
          disabled={submitting || loading}
        >
          {submitting ? t("resetUpdating") : t("resetSubmit")}
        </Button>
      </form>
    </AuthLayout>
  );
}
