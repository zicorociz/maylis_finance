import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { AuthLayout } from "@/components/auth-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updatePassword, useAuth } from "@/lib/auth";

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
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      toast.error("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    const { error } = await updatePassword(password).catch(() => ({
      error: new Error("Connection unavailable"),
    }));
    setSubmitting(false);
    if (error) {
      setFormError(
        "This request could not be completed. Check your details and connection, then try again.",
      );
      return;
    }
    toast.success("Password updated");
    navigate({ to: "/app", replace: true });
  }

  if (sessionError)
    return (
      <AuthLayout title="Session unavailable" description={sessionError}>
        <Button onClick={() => window.location.reload()}>Try again</Button>
      </AuthLayout>
    );
  if (!loading && !session) {
    return (
      <AuthLayout
        title="Link expired"
        description="This password reset link is invalid or has expired. Request a new one."
      >
        <Button className="w-full" asChild>
          <Link to="/forgot-password">Request a new link</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Set a new password" description="Choose a password you haven't used before.">
      <form onSubmit={onSubmit} className="space-y-5">
        {formError && (
          <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="password">New password</Label>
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
          <Label htmlFor="confirm">Confirm password</Label>
          <Input
            id="confirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        <Button type="submit" className="w-full" disabled={submitting || loading}>
          {submitting ? "Updating…" : "Update password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
