"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch, refreshSession, setAccessToken } from "@/lib/api/client";

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  role: string; // role key (system or custom)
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
        // Try refresh to restore an access token from the HttpOnly refresh cookie.
        const session = await refreshSession();
        if (mounted) setUser(session?.user ?? null);
      } catch {
        setAccessToken(null);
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
    if (user && isLogin) router.replace("/workforce");
  }, [loading, user, pathname, router]);

  const login = React.useCallback(async (email: string, password: string) => {
    const data = await apiFetch<{ accessToken: string; user: AuthUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    router.replace("/workforce");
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
    (key: string) => !!user && ((user.role || "").toUpperCase() === "SUPERUSER" || user.permissions.includes(key)),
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
