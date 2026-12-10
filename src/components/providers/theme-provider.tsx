"use client";

import * as React from "react";

type Theme = "light" | "dark" | "system";
type ResolvedTheme = "light" | "dark";

type ThemeContextValue = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: ResolvedTheme;
};

const ThemeContext = React.createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = "theme";

let themeSnapshot: Theme = "light";
let resolvedSnapshot: ResolvedTheme = "light";
let initialized = false;
const listeners = new Set<() => void>();

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark" || value === "system";
}

function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const resolved = theme === "system" ? getSystemTheme() : theme;
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(resolved);
  root.style.colorScheme = resolved;
}

function syncSnapshots(theme: Theme) {
  themeSnapshot = theme;
  resolvedSnapshot = theme === "system" ? getSystemTheme() : theme;
}

function notify() {
  listeners.forEach((listener) => listener());
}

function handleSystemThemeChange() {
  if (themeSnapshot !== "system") return;
  const next = getSystemTheme();
  if (next === resolvedSnapshot) return;
  resolvedSnapshot = next;
  applyTheme("system");
  notify();
}

function initializeStore() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  const stored = window.localStorage.getItem(STORAGE_KEY);
  syncSnapshots(isTheme(stored) ? stored : "light");
  applyTheme(themeSnapshot);
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", handleSystemThemeChange);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  initializeStore();
  return () => {
    listeners.delete(listener);
  };
}

function getThemeSnapshot(): Theme {
  return themeSnapshot;
}

function getResolvedSnapshot(): ResolvedTheme {
  return resolvedSnapshot;
}

function getServerSnapshot(): Theme {
  return "light";
}

function getServerResolvedSnapshot(): ResolvedTheme {
  return "light";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = React.useSyncExternalStore(subscribe, getThemeSnapshot, getServerSnapshot);
  const resolvedTheme = React.useSyncExternalStore(subscribe, getResolvedSnapshot, getServerResolvedSnapshot);

  const setTheme = React.useCallback((next: Theme) => {
    if (typeof window === "undefined") return;
    initializeStore();
    window.localStorage.setItem(STORAGE_KEY, next);
    syncSnapshots(next);
    applyTheme(next);
    notify();
  }, []);

  const value = React.useMemo(() => ({ theme, setTheme, resolvedTheme }), [theme, setTheme, resolvedTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
