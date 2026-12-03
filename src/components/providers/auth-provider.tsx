"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch, setAccessToken } from "@/lib/api/client";

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  role: "SUPERUSER" | "ADMIN" | "VIEWER";
  employeeId: string | null;
  permissions: string[];
};

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (key: string) => boolean;
  refreshMe: () => Promise<void>;
};

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [loading, setLoading] = React.useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const refreshMe = React.useCallback(async () => {
    try {
      const me = await apiFetch<AuthUser>("/auth/me");
      setUser(me);
    } catch {
      setUser(null);
    }
  }, []);

  React.useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        // try refresh to get access token cookie session
        const refreshed = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000/api/v1"}/auth/refresh`,
          { method: "POST", credentials: "include" }
        );
        if (refreshed.ok) {
          const data = await refreshed.json();
          setAccessToken(data.accessToken);
          if (mounted) setUser(data.user);
        } else {
          setAccessToken(null);
          if (mounted) setUser(null);
        }
      } catch {
        if (mounted) setUser(null);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  React.useEffect(() => {
    if (loading) return;
    const isLogin = pathname === "/login";
    if (!user && !isLogin) router.replace("/login");
    if (user && isLogin) router.replace("/");
  }, [loading, user, pathname, router]);

  const login = React.useCallback(async (email: string, password: string) => {
    const data = await apiFetch<{ accessToken: string; user: AuthUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    router.replace("/");
  }, [router]);

  const logout = React.useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {}
    setAccessToken(null);
    setUser(null);
    router.replace("/login");
  }, [router]);

  const hasPermission = React.useCallback(
    (key: string) => !!user && (user.role === "SUPERUSER" || user.permissions.includes(key)),
    [user]
  );

  const value = React.useMemo(() => ({ user, loading, login, logout, hasPermission, refreshMe }), [user, loading, login, logout, hasPermission, refreshMe]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
