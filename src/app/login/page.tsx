"use client";

import * as React from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { BRAND_LOGO_SRC, BRAND_NAME } from "@/components/dashboard/brand";

export default function LoginPage() {
  const { login, loading } = useAuth();
  const isDev = process.env.NODE_ENV !== "production";
  const [email, setEmail] = React.useState(isDev ? "ananya.rao@fallkm.tech" : "");
  const [password, setPassword] = React.useState(isDev ? "ChangeMe!2026" : "");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const isBusy = submitting || loading;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isBusy) return;
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-root relative flex min-h-svh items-center justify-center overflow-hidden px-4 py-10 sm:px-6">
      {/* Ambient background */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="login-bg-base absolute inset-0" />
        <div className="login-glow login-glow-a absolute -left-24 -top-24 h-72 w-72 rounded-full sm:h-[28rem] sm:w-[28rem]" />
        <div className="login-glow login-glow-b absolute -right-20 top-1/4 h-64 w-64 rounded-full sm:h-[24rem] sm:w-[24rem]" />
        <div className="login-glow login-glow-c absolute bottom-[-6rem] left-1/3 h-72 w-72 rounded-full sm:h-[26rem] sm:w-[26rem]" />
        <div className="login-blob login-blob-a absolute left-[6%] top-[12%] h-28 w-28 rounded-[2.2rem] sm:h-40 sm:w-40" />
        <div className="login-blob login-blob-b absolute right-[8%] top-[14%] h-20 w-20 rounded-[1.8rem] sm:h-28 sm:w-28" />
        <div className="login-blob login-blob-c absolute bottom-[10%] left-[10%] h-16 w-24 rounded-[1.6rem] sm:h-24 sm:w-36" />
        <div className="login-blob login-blob-d absolute bottom-[14%] right-[12%] h-24 w-24 rounded-full sm:h-36 sm:w-36" />
        <div className="login-grid absolute inset-0 opacity-[0.35]" />
      </div>

      <main className="relative z-10 w-full max-w-[460px]">
        <div className="login-card clay-card animate-login-rise rounded-[24px] p-7 sm:p-8">
          <div className="mb-8">
            <div className="animate-login-fade mb-7 flex h-[64px] w-full max-w-[320px] items-center overflow-hidden sm:h-[72px] sm:max-w-[360px]">
              {/* eslint-disable-next-line @next/next/no-img-element -- static brand logo; plain img is most reliable across local/Vercel */}
              <img
                src={BRAND_LOGO_SRC}
                alt={BRAND_NAME}
                width={2172}
                height={724}
                loading="eager"
                decoding="async"
                draggable={false}
                className="block h-full w-full object-contain object-left"
              />
            </div>
            <p className="eyebrow mb-3 text-[11px] tracking-[0.22em] text-primary/80">
              HAN DIGITAL
            </p>
            <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-foreground sm:text-[2rem]">
              Operations Command
            </h1>
            <p className="mt-2.5 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
              Sign in to access the dashboard.
            </p>
          </div>

          <form onSubmit={onSubmit} className="space-y-5">
            <div className="space-y-2">
              <label htmlFor="login-email" className="block text-[13px] font-medium text-foreground/90">
                Email
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="clay-input block w-full rounded-[14px] px-4 py-3.5 pr-4 text-[15px] outline-none transition-all duration-200"
                placeholder="you@company.com"
                required
                aria-invalid={error ? true : undefined}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="login-password" className="block text-[13px] font-medium text-foreground/90">
                  Password
                </label>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="clay-input block w-full rounded-[14px] px-4 py-3.5 pr-12 text-[15px] outline-none transition-all duration-200"
                  placeholder="Enter your password"
                  required
                  aria-invalid={error ? true : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="login-eye-toggle absolute right-2 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-[10px] text-muted-foreground transition-all duration-200 hover:bg-primary/[0.06] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 focus-visible:ring-offset-[oklch(0.982_0.005_96)] dark:focus-visible:ring-offset-[oklch(0.22_0.016_162)]"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  aria-controls="login-password"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  <span className="relative size-[18px]">
                    <Eye
                      className={`absolute inset-0 size-[18px] transition-all duration-200 ${showPassword ? "scale-75 opacity-0" : "scale-100 opacity-100"}`}
                      aria-hidden
                    />
                    <EyeOff
                      className={`absolute inset-0 size-[18px] transition-all duration-200 ${showPassword ? "scale-100 opacity-100" : "scale-75 opacity-0"}`}
                      aria-hidden
                    />
                  </span>
                </button>
              </div>
            </div>

            <div className="min-h-[1.25rem]" aria-live="polite" aria-atomic="true">
              {error ? (
                <div
                  role="alert"
                  className="login-error animate-login-fade rounded-[14px] border border-destructive/15 bg-destructive/[0.045] px-4 py-3 text-[13px] leading-relaxed text-destructive"
                >
                  {error}
                </div>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="clay-button group relative inline-flex w-full items-center justify-center gap-2 rounded-[16px] px-4 py-3.5 text-[15px] font-semibold tracking-[0.01em] text-white transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4f7a63]/50 focus-visible:ring-offset-2 focus-visible:ring-offset-[#fbf8f3] dark:text-[#13241c] dark:focus-visible:ring-[#7db897]/40 dark:focus-visible:ring-offset-[#1e2825] disabled:pointer-events-none disabled:opacity-70"
            >
              {isBusy ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  <span>Signing in…</span>
                </>
              ) : (
                <span>Sign in</span>
              )}
            </button>
          </form>

          {process.env.NODE_ENV !== "production" ? (
            <p className="mt-6 text-center text-[12px] leading-relaxed text-muted-foreground/80">
              Demo superuser is pre-seeded in local development.
            </p>
          ) : null}
        </div>

        <p className="mt-6 text-center text-[11px] tracking-wide text-muted-foreground/60">
          Secure access for authorised HAN DIGITAL personnel
        </p>
      </main>
    </div>
  );
}
