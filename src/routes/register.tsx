import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resendSignupCode, signUpWithEmail, useAuth, verifySignupOtp } from "@/lib/auth";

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
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setFormError(
        "Konfirmasi password tidak sama dengan password. Ketik ulang dengan persis sama.",
      );
      confirmRef.current?.focus();
      return;
    }
    setSubmitting(true);
    const { data, error } = await signUpWithEmail(email.trim(), password, fullName.trim()).catch(
      () => ({ data: { session: null }, error: new Error("Connection unavailable") }),
    );
    setSubmitting(false);
    if (error) {
      setFormError(
        "This request could not be completed. Check your details and connection, then try again.",
      );
      return;
    }
    if (!data.session) {
      setOtp("");
      setOtpError("");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setStep("verify");
      return;
    }
    toast.success("Account created");
    navigate({ to: "/app", replace: true });
  }

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    if (verifying) return;
    setOtpError("");
    if (otp.length !== OTP_LENGTH) {
      setOtpError(`Masukkan ${OTP_LENGTH} digit kode dari emailmu.`);
      return;
    }
    setVerifying(true);
    const { data, error } = await verifySignupOtp(email.trim(), otp).catch(() => ({
      data: { session: null },
      error: new Error("Connection unavailable"),
    }));
    setVerifying(false);
    if (error) {
      setOtpError(
        "Kode belum bisa diverifikasi. Pastikan 6 digitnya benar dan belum kedaluwarsa, atau kirim ulang kode baru.",
      );
      return;
    }
    toast.success("Email terverifikasi. Akunmu sudah aktif.");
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
      toast.error("Kode belum bisa dikirim ulang. Tunggu sebentar lalu coba lagi.");
      return;
    }
    toast.success(`Kode baru dikirim ke ${email.trim()}.`);
    setOtp("");
    setOtpError("");
    setCooldown(RESEND_COOLDOWN_SECONDS);
  }

  if (step === "verify") {
    return (
      <AuthLayout
        title="Verifikasi Kode Email"
        description={`Kami telah mengirimkan kode verifikasi ke ${email.trim()}. Masukkan kode tersebut di bawah ini untuk mengaktifkan akunmu.`}
      >
        <form onSubmit={onVerify} className="space-y-5" noValidate>
          {otpError && (
            <p
              role="alert"
              className="rounded-xl border-2 border-black bg-white p-3 text-sm font-semibold text-destructive shadow-[3px_3px_0px_0px_#000000]"
            >
              {otpError}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="otp">Kode OTP (6 digit)</Label>
            <Input
              id="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={OTP_LENGTH}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH))}
              placeholder="000000"
              aria-invalid={otpError ? true : undefined}
              className="h-16 rounded-xl text-center text-3xl font-extrabold tracking-[0.4em] shadow-[4px_4px_0px_0px_#000000] md:text-3xl"
            />
          </div>
          <Button
            type="submit"
            className="w-full"
            disabled={verifying || otp.length !== OTP_LENGTH}
          >
            {verifying ? "Memverifikasi…" : "Verifikasi & Masuk"}
          </Button>
        </form>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10"
            disabled={resending || cooldown > 0}
            onClick={onResend}
          >
            {resending
              ? "Mengirim…"
              : cooldown > 0
                ? `Kirim ulang kode (${cooldown} dtk)`
                : "Kirim ulang kode"}
          </Button>
          <Button variant="link" size="sm" className="h-10" asChild>
            <Link to="/login">Kembali ke Login</Link>
          </Button>
        </div>
        <p className="mt-4 text-xs font-medium text-[#222222]">
          Belum ada email? Cek folder spam. Salah alamat email?{" "}
          <button
            type="button"
            className="font-bold text-[#111111] underline"
            onClick={() => setStep("form")}
          >
            Ubah email
          </button>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      description="Create your account, then confirm your email with a 6-digit code."
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" className="font-bold text-[#111111] hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-5">
        {formError && (
          <p
            role="alert"
            className="rounded-xl border-2 border-black bg-white p-3 text-sm font-semibold text-destructive shadow-[3px_3px_0px_0px_#000000]"
          >
            {formError}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="fullName">Full name</Label>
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
          <Label htmlFor="email">Email</Label>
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
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm Password</Label>
          <Input
            id="confirmPassword"
            ref={confirmRef}
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Type the same password again"
            aria-invalid={mismatch ? true : undefined}
            aria-describedby={mismatch ? "confirmPassword-error" : undefined}
          />
          {mismatch && (
            <p id="confirmPassword-error" className="text-sm font-semibold text-destructive">
              Password dan konfirmasi belum sama.
            </p>
          )}
        </div>
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? "Creating account…" : "Create account"}
        </Button>
      </form>
    </AuthLayout>
  );
}
