"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, MailCheck } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { useAuth } from "@/components/auth/AuthProvider";
import { friendlyAuthError } from "@/lib/authErrors";
import { resendCooldownRemaining } from "@/lib/emailVerification";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoginShowcase } from "@/components/auth/LoginShowcase";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { toast } from "sonner";

type Mode = "login" | "register" | "reset" | "verify";

function readReturnTo(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("returnTo");
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  return raw;
}

export default function LoginPage() {
  const { user, loading, login, loginWithGoogle, register, resetPassword, resendVerification } = useAuth();
  const [returnTo] = React.useState<string | null>(readReturnTo);
  const router = useRouter();
  const [mode, setMode] = React.useState<Mode>("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [name, setName] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [googleSubmitting, setGoogleSubmitting] = React.useState(false);
  // Email-verification screen state.
  const [verifyNotice, setVerifyNotice] = React.useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());
  const cooldownMs = resendCooldownRemaining(lastSentAt, now);

  // Tick once a second only while the resend cooldown is running.
  React.useEffect(() => {
    if (cooldownMs <= 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [cooldownMs > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Landing here from the link in the verification email (?verified=1).
  React.useEffect(() => {
    if (new URLSearchParams(window.location.search).get("verified") === "1") {
      toast.success("Email verified — you can sign in now.");
      const url = new URL(window.location.href);
      url.searchParams.delete("verified");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }, []);

  // Phase 1 (roadmap v3): onboarding is no longer a forced gate — every
  // signed-in user, new or returning, lands on the dashboard or the internal
  // page they were trying to open (e.g. a people-only share).
  React.useEffect(() => {
    if (!loading && user) {
      router.replace(returnTo || "/dashboard");
    }
  }, [loading, user, router, returnTo]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
        toast.success("Welcome back!");
      } else if (mode === "register") {
        const { emailSent } = await register(email, password, name || email.split("@")[0]);
        // No sign-in yet: the account is only usable after the emailed link is clicked.
        setVerifyNotice(emailSent ? null : "We created your account but couldn't send the email yet. Press Resend below.");
        if (emailSent) setLastSentAt(Date.now());
        setNow(Date.now());
        setMode("verify");
      } else if (mode === "verify") {
        // "I've verified — sign in": try a normal sign-in with what the user already typed.
        await login(email, password);
        toast.success("Welcome!");
      } else {
        await resetPassword(email);
        toast.success("Password reset email sent");
        setMode("login");
      }
    } catch (err: any) {
      if (err?.code === "auth/email-not-verified") {
        // Correct password, but the email link hasn't been clicked yet.
        setVerifyNotice(mode === "verify" ? "Not verified yet — open the link in your email first." : "Please verify your email before signing in. We sent you a link when you registered.");
        setMode("verify");
      } else {
        toast.error(friendlyAuthError(err?.code));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function onResend() {
    if (cooldownMs > 0 || !email || !password) return;
    setSubmitting(true);
    try {
      const result = await resendVerification(email, password);
      if (result === "already-verified") {
        toast.success("Your email is already verified — signing you in.");
      } else {
        setLastSentAt(Date.now());
        setNow(Date.now());
        setVerifyNotice(null);
        toast.success("Verification email sent. Check your inbox (and spam).");
      }
    } catch (err: any) {
      toast.error(friendlyAuthError(err?.code));
    } finally {
      setSubmitting(false);
    }
  }

  async function onGoogleClick() {
    setGoogleSubmitting(true);
    try {
      await loginWithGoogle();
      toast.success("Welcome!");
    } catch (err: any) {
      // Popup closed by the user isn't a real error — don't show a toast for it.
      if (err?.code !== "auth/popup-closed-by-user" && err?.code !== "auth/cancelled-popup-request") {
        toast.error(err?.message || "Google sign-in failed. Please try again.");
      }
    } finally {
      setGoogleSubmitting(false);
    }
  }

  const titles: Record<Mode, [string, string]> = {
    login: ["Welcome back", "Sign in to pick up where you left off."],
    register: ["Create your account", "Set up your own learning library."],
    reset: ["Reset your password", "We’ll email you a reset link."],
    verify: ["Check your email", "One more step before you can sign in."],
  };
  const [title, subtitle] = titles[mode];
  const busy = submitting || googleSubmitting;
  const switchMode = (next: Mode) => {
    setVerifyNotice(null);
    setShowPassword(false);
    setMode(next);
  };
  const link = "cursor-pointer rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  // Taller controls for this page only, via the app's shared control variables.
  // 16px text also stops iOS from zooming into a focused field.
  const field = "rounded-xl px-3.5";

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <LoginShowcase />

      <main className="relative flex min-w-0 flex-col px-[clamp(1.25rem,5vw,4rem)] pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] [--control-h:3.25rem] [--control-text:1rem]">
        {/* Lamp glow behind the form on small screens, where the side panel is hidden. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(60%_100%_at_50%_0%,hsl(var(--accent)/0.16),transparent)] lg:hidden" />
        <header className="relative flex items-center justify-between">
          <div className="flex items-center gap-2 lg:invisible">
            <BrandMark />
            <span className="font-display text-lg font-semibold">Study Lamp</span>
          </div>
          <ThemeToggle />
        </header>

        <div className="relative mx-auto flex w-full max-w-[26rem] flex-1 flex-col justify-center py-8">
          <h1 className="font-display text-[clamp(1.875rem,1.4rem+1.8vw,2.5rem)] font-semibold leading-tight">{title}</h1>
          <p className="mt-2 text-base text-muted-foreground">{subtitle}</p>

          {mode === "verify" && (
            <div className="mt-6 space-y-3">
              <div className="flex items-start gap-3 rounded-xl border border-border bg-secondary/50 p-4 text-sm">
                <MailCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
                <div className="space-y-1">
                  <p>We sent a verification link to <strong className="break-all">{email || "your email"}</strong>.</p>
                  <p className="text-muted-foreground">Open it, then come back here and sign in. Can’t find it? Check your spam folder.</p>
                </div>
              </div>
              {verifyNotice && <p role="status" className="text-sm text-destructive">{verifyNotice}</p>}
            </div>
          )}

          {(mode === "login" || mode === "register") && (
            <>
              <Button type="button" variant="outline" className="mt-8 w-full gap-2.5 rounded-xl" disabled={busy} loading={googleSubmitting} loadingText="Connecting…" onClick={onGoogleClick}>
                <GoogleIcon className="!size-5" />
                Continue with Google
              </Button>
              <div className="my-6 flex items-center gap-3 text-sm text-muted-foreground">
                <div className="h-px flex-1 bg-border" />
                or use email
                <div className="h-px flex-1 bg-border" />
              </div>
            </>
          )}

          <form onSubmit={onSubmit} className={mode === "reset" || mode === "verify" ? "mt-8 space-y-5" : "space-y-5"}>
            {mode === "register" && (
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" className={field} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" required />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" className={field} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
            </div>
            {mode !== "reset" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="password">{mode === "verify" ? "Password (to sign in or resend)" : "Password"}</Label>
                  {mode === "login" && (
                    <button type="button" className={`${link} text-sm`} onClick={() => switchMode("reset")}>Forgot password?</button>
                  )}
                </div>
                <div className="relative">
                  <Input id="password" type={showPassword ? "text" : "password"} className={`${field} pr-14`} autoComplete={mode === "register" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === "register" ? "At least 6 characters" : "Your password"} required minLength={6} />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 flex w-12 cursor-pointer items-center justify-center rounded-r-xl text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {showPassword ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
                  </button>
                </div>
              </div>
            )}
            <Button type="submit" className="w-full rounded-xl font-semibold" disabled={busy} loading={submitting} loadingText="Please wait…">
              {mode === "login" ? "Sign in" : mode === "register" ? "Create account" : mode === "verify" ? "I’ve verified, sign in" : "Send reset link"}
            </Button>
            {mode === "verify" && (
              <Button type="button" variant="outline" className="w-full rounded-xl" disabled={submitting || cooldownMs > 0 || !password} onClick={onResend}>
                {cooldownMs > 0 ? `Resend email in ${Math.ceil(cooldownMs / 1000)}s` : "Resend verification email"}
              </Button>
            )}
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {mode === "login" && "New to Study Lamp? "}
            {mode === "register" && "Already have an account? "}
            <button type="button" className={link} onClick={() => switchMode(mode === "login" ? "register" : "login")}>
              {mode === "login" ? "Create an account" : mode === "register" ? "Sign in" : mode === "verify" ? "Use a different email" : "Back to sign in"}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.25 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A10.99 10.99 0 0 0 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09A6.6 6.6 0 0 1 5.49 12c0-.73.13-1.43.35-2.09V7.07H2.18A11 11 0 0 0 1 12c0 1.77.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}
