import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resendSignupCode, signUpWithEmail, useAuth, verifySignupOtp } from "@/lib/auth";
import { useLanguage } from "@/lib/i18n";

export const Route = createFileRoute("/register")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Create your account — Maylis Finance" },
      {
        name: "description",
        content: "Create a Maylis Finance account and start tracking every rupiah.",
      },
      { property: "og:title", content: "Create your account — Maylis Finance" },
      {
        property: "og:description",
        content: "Start tracking your bank accounts, e-wallets and cash.",
      },
    ],
  }),
  component: RegisterPage,
});

type Step = "form" | "verify";
const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

function RegisterPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { session, loading } = useAuth();
  const [step, setStep] = useState<Step>("form");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const confirmRef = useRef<HTMLInputElement>(null);
  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;

  useEffect(() => {
    if (!loading && session) navigate({ to: "/app", replace: true });
  }, [loading, session, navigate]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    if (password.length < 8) {
      toast.error(t("regPasswordShort"));
      return;
    }
    if (password !== confirmPassword) {
      setFormError(t("regMismatchError"));
      confirmRef.current?.focus();
      return;
    }
    setSubmitting(true);
    const { data, error } = await signUpWithEmail(email.trim(), password, fullName.trim()).catch(
      () => ({ data: { session: null }, error: new Error("Connection unavailable") }),
    );
    setSubmitting(false);
    if (error) {
      setFormError(t("regGenericError"));
      return;
    }
    if (!data.session) {
      setOtp("");
      setOtpError("");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setStep("verify");
      return;
    }
    toast.success(t("regCreated"));
    navigate({ to: "/app", replace: true });
  }

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    if (verifying) return;
    setOtpError("");
    if (otp.length !== OTP_LENGTH) {
      setOtpError(t("regOtpTooShort"));
      return;
    }
    setVerifying(true);
    const { data, error } = await verifySignupOtp(email.trim(), otp).catch(() => ({
      data: { session: null },
      error: new Error("Connection unavailable"),
    }));
    setVerifying(false);
    if (error) {
      setOtpError(t("regOtpInvalid"));
      return;
    }
    toast.success(t("regVerified"));
    navigate({ to: data.session ? "/app" : "/login", replace: true });
  }

  async function onResend() {
    if (resending || cooldown > 0) return;
    setResending(true);
    const { error } = await resendSignupCode(email.trim()).catch(() => ({
      error: new Error("Connection unavailable"),
    }));
    setResending(false);
    if (error) {
      toast.error(t("regResendFail"));
      return;
    }
    toast.success(t("regResent", { email: email.trim() }));
    setOtp("");
    setOtpError("");
    setCooldown(RESEND_COOLDOWN_SECONDS);
  }

  if (step === "verify") {
    return (
      <AuthLayout
        title={t("regVerifyTitle")}
        description={t("regVerifyDesc", { email: email.trim() })}
      >
        <form onSubmit={onVerify} className="space-y-5" noValidate>
          {otpError && (
            <p
              role="alert"
              className="rounded-xl border border-border bg-card p-3 text-sm font-semibold text-danger shadow-soft"
            >
              {otpError}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="otp">{t("regOtpLabel")}</Label>
            <Input
              id="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={OTP_LENGTH}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH))}
              placeholder="000000"
              aria-invalid={otpError ? true : undefined}
              className="h-16 rounded-xl text-center text-3xl font-bold tracking-[0.4em] shadow-card md:text-3xl"
            />
          </div>
          <Button
            type="submit"
            className="w-full"
            loading={verifying}
            disabled={verifying || otp.length !== OTP_LENGTH}
          >
            {verifying ? t("regVerifying") : t("regVerifyButton")}
          </Button>
        </form>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10"
            loading={resending}
            disabled={resending || cooldown > 0}
            onClick={onResend}
          >
            {resending
              ? t("regResending")
              : cooldown > 0
                ? t("regResendWait", { n: cooldown })
                : t("regResend")}
          </Button>
          <Button variant="link" size="sm" className="h-10" asChild>
            <Link to="/login">{t("regBackToLogin")}</Link>
          </Button>
        </div>
        <p className="mt-4 text-xs font-medium text-muted-foreground">
          {t("regNoEmail")}{" "}
          <button
            type="button"
            className="font-bold text-foreground underline"
            onClick={() => setStep("form")}
          >
            {t("regEditEmail")}
          </button>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t("regTitle")}
      description={t("regDesc")}
      footer={
        <>
          {t("regHaveAccount")}{" "}
          <Link to="/login" className="link-line font-bold text-foreground">
            {t("regLogIn")}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-5">
        {formError && (
          <p
            role="alert"
            className="rounded-xl border border-border bg-card p-3 text-sm font-semibold text-danger shadow-soft"
          >
            {formError}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="fullName">{t("regFullName")}</Label>
          <Input
            id="fullName"
            autoComplete="name"
            maxLength={80}
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Maylis"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">{t("regEmail")}</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@email.com"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">{t("regPassword")}</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("regPasswordPlaceholder")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmPassword">{t("regConfirm")}</Label>
          <Input
            id="confirmPassword"
            ref={confirmRef}
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder={t("regConfirmPlaceholder")}
            aria-invalid={mismatch ? true : undefined}
            aria-describedby={mismatch ? "confirmPassword-error" : undefined}
          />
          {mismatch && (
            <p id="confirmPassword-error" className="text-sm font-semibold text-danger">
              {t("regMismatchInline")}
            </p>
          )}
        </div>
        <Button type="submit" className="w-full" loading={submitting} disabled={submitting}>
          {submitting ? t("regSubmitting") : t("regSubmit")}
        </Button>
      </form>
    </AuthLayout>
  );
}
