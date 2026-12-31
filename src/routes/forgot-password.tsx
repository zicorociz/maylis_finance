import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendPasswordReset } from "@/lib/auth";
import { useLanguage } from "@/lib/i18n";

export const Route = createFileRoute("/forgot-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Reset your password — Maylis Finance" },
      { name: "description", content: "Send yourself a password reset link for Maylis Finance." },
      { property: "og:title", content: "Reset your password — Maylis Finance" },
      { property: "og:description", content: "Send yourself a password reset link." },
    ],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const { t } = useLanguage();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    setSubmitting(true);
    const { error } = await sendPasswordReset(email.trim()).catch(() => ({
      error: new Error("Connection unavailable"),
    }));
    setSubmitting(false);
    if (error) {
      setFormError(t("authRequestFail"));
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <AuthLayout title={t("forgotSentTitle")} description={t("forgotSentDesc", { email })}>
        <Button className="w-full" asChild>
          <Link to="/login">{t("backToLogin")}</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t("forgotTitle")}
      description={t("forgotDesc")}
      footer={
        <Link to="/login" className="link-line font-bold text-foreground">
          {t("backToLogin")}
        </Link>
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
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("authEmailPlaceholder")}
          />
        </div>
        <Button type="submit" className="w-full" loading={submitting} disabled={submitting}>
          {submitting ? t("forgotSending") : t("forgotSubmit")}
        </Button>
      </form>
    </AuthLayout>
  );
}
