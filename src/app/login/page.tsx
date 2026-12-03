"use client";

import * as React from "react";
import { useAuth } from "@/components/providers/auth-provider";

export default function LoginPage() {
  const { login, loading } = useAuth();
  const [email, setEmail] = React.useState("ananya.rao@fallkm.tech");
  const [password, setPassword] = React.useState("ChangeMe!2026");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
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
    <div className="flex min-h-svh items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-2xl border border-border/70 bg-card/80 p-6 shadow-sm backdrop-blur">
        <div className="mb-6">
          <div className="text-xs font-semibold uppercase tracking-[0.24em] text-muted-foreground">FALLKM TECH LLP</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Operations Command</h1>
          <p className="mt-1 text-sm text-muted-foreground">Sign in to access the dashboard.</p>
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none ring-primary/30 focus:ring-2"
              required
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none ring-primary/30 focus:ring-2"
              required
            />
          </label>
          {error ? <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div> : null}
          <button
            type="submit"
            disabled={submitting || loading}
            className="inline-flex w-full items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="mt-4 text-xs text-muted-foreground">Demo superuser is pre-seeded in local development.</p>
      </div>
    </div>
  );
}
