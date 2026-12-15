"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Palette, RotateCcw, Settings2, SlidersHorizontal, Type, UserRound } from "lucide-react";
import { FernlyProjectDashboard } from "@/components/ui/fernly-project-dashboard";
import { PageHeader, Panel, SectionHeading } from "@/components/dashboard/page-header";
import { cn } from "@/lib/utils";

const ACCENTS = [
  { label: "Indigo", value: "#4f46e5" },
  { label: "Emerald", value: "#059669" },
  { label: "Rose", value: "#e11d48" },
] as const;

type Accent = (typeof ACCENTS)[number]["value"];

const DEFAULTS = {
  accent: "#4f46e5" as Accent,
  workspaceName: "Fernly Launch Workspace",
  userName: "Alex Morgan",
  theme: "light" as "light" | "dark",
};

export default function FernlyPage() {
  const [accent, setAccent] = React.useState<Accent>(DEFAULTS.accent);
  const [workspaceName, setWorkspaceName] = React.useState(DEFAULTS.workspaceName);
  const [userName, setUserName] = React.useState(DEFAULTS.userName);
  const [theme, setTheme] = React.useState<"light" | "dark">(DEFAULTS.theme);

  const reset = () => {
    setAccent(DEFAULTS.accent);
    setWorkspaceName(DEFAULTS.workspaceName);
    setUserName(DEFAULTS.userName);
    setTheme(DEFAULTS.theme);
  };

  const propsPreview = {
    accent,
    workspaceName,
    userName,
    theme,
    className: undefined as string | undefined,
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Standalone integration"
        title="Fernly Workspace"
        description="This route demonstrates the standalone Fernly project dashboard component. The original supplied fernly-project-dashboard.tsx file was not present in the repository, so this is a compatible same-API implementation built for integration into the HAN DIGITAL dashboard shell."
        actions={
          <>
            <Link
              href="/"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium transition-colors hover:bg-muted"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Overview
            </Link>
            <Link
              href="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium transition-colors hover:bg-muted"
            >
              <Settings2 className="size-3.5" aria-hidden="true" />
              Settings
            </Link>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <Panel className="h-fit p-4 sm:p-5">
          <SectionHeading
            title="Component controls"
            description="Adjust the standalone component props."
            action={
              <button
                type="button"
                onClick={reset}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/20"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Reset
              </button>
            }
          />

          <div className="mt-5 space-y-5">
            <fieldset>
              <legend className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                <Palette className="size-3.5" aria-hidden="true" />
                Accent
              </legend>
              <div className="grid grid-cols-3 gap-2">
                {ACCENTS.map((option) => {
                  const active = accent === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setAccent(option.value)}
                      className={cn(
                        "flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/20",
                        active
                          ? "border-transparent text-white shadow-sm"
                          : "border-border bg-background text-foreground hover:bg-muted",
                      )}
                      style={active ? { backgroundColor: option.value } : undefined}
                      aria-pressed={active}
                    >
                      <span
                        className="size-2.5 rounded-full border border-black/5"
                        style={{ backgroundColor: option.value }}
                        aria-hidden="true"
                      />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <label className="block">
              <span className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                <Type className="size-3.5" aria-hidden="true" />
                Workspace name
              </span>
              <input
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-4 focus:ring-ring/15"
                placeholder="Workspace name"
              />
            </label>

            <label className="block">
              <span className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                <UserRound className="size-3.5" aria-hidden="true" />
                User name
              </span>
              <input
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-4 focus:ring-ring/15"
                placeholder="User name"
              />
            </label>

            <fieldset>
              <legend className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                Component theme
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {(["light", "dark"] as const).map((option) => {
                  const active = theme === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setTheme(option)}
                      className={cn(
                        "rounded-xl border px-3 py-2 text-sm font-medium capitalize transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/20",
                        active
                          ? "border-primary/30 bg-primary/10 text-foreground"
                          : "border-border bg-background hover:bg-muted",
                      )}
                      aria-pressed={active}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                This controls the component&apos;s <code className="rounded bg-muted px-1 py-0.5">theme</code> prop and is independent from the app theme.
              </p>
            </fieldset>

            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Prop inspector</p>
              <pre className="overflow-x-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-foreground/85">
                <code>{JSON.stringify(propsPreview, null, 2)}</code>
              </pre>
            </div>
          </div>
        </Panel>

        <div className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-3 px-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Live preview</p>
            <p className="text-xs text-muted-foreground">Standalone component rendered inside dashboard shell</p>
          </div>
          <div className="rounded-[30px] border border-border/70 bg-card/40 p-2 sm:p-3">
            <FernlyProjectDashboard
              accent={accent}
              workspaceName={workspaceName || DEFAULTS.workspaceName}
              userName={userName || DEFAULTS.userName}
              theme={theme}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
