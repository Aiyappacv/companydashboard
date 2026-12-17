"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCw, X } from "lucide-react";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { Sidebar, MobileSidebar } from "@/components/dashboard/sidebar";
import { Topbar } from "@/components/dashboard/topbar";
import { Button } from "@/components/ui/button";
import { DATE_RANGE_OPTIONS, formatDateTime } from "@/lib/utils/date";
import { cn } from "@/lib/utils";
import { moduleViewKey } from "@/lib/rbac/modules";

function ContextBar() {
  const { filters, setFilters, resetFilters, activeFilterCount, model } = useDashboard();
  const router = useRouter();
  const [refreshing, setRefreshing] = React.useState(false);

  const project = filters.projectId !== "all"
    ? model.allProjects.find((candidate) => candidate.id === filters.projectId)
    : null;
  const manager = filters.managerId !== "all"
    ? model.managers.find((candidate) => candidate.employeeId === filters.managerId)
    : null;
  const rangeLabel = DATE_RANGE_OPTIONS.find((option) => option.value === filters.dateRange)?.label;

  const visible =
    activeFilterCount > 0 || filters.search.trim().length > 0;

  if (!visible) return null;

  const chips: { key: string; label: string; onClear: () => void }[] = [];
  if (project) {
    chips.push({
      key: "project",
      label: `${project.code} · ${project.client}`,
      onClear: () => setFilters({ projectId: "all" }),
    });
  }
  if (filters.designation !== "all") {
    chips.push({
      key: "designation",
      label: filters.designation,
      onClear: () => setFilters({ designation: "all" }),
    });
  }
  if (manager) {
    chips.push({
      key: "manager",
      label: manager.name,
      onClear: () => setFilters({ managerId: "all" }),
    });
  }
  if (filters.employmentType !== "all") {
    chips.push({
      key: "employment",
      label: filters.employmentType,
      onClear: () => setFilters({ employmentType: "all" }),
    });
  }
  if (filters.dateRange !== "all") {
    chips.push({
      key: "range",
      label: rangeLabel ?? filters.dateRange,
      onClear: () => setFilters({ dateRange: "all" }),
    });
  }
  if (filters.search.trim()) {
    chips.push({
      key: "search",
      label: `“${filters.search.trim()}”`,
      onClear: () => setFilters({ search: "" }),
    });
  }

  return (
    <div className="border-b border-border/50 bg-muted/25 px-3 py-2 sm:px-5 print:hidden">
      <div className="mx-auto flex max-w-[98rem] flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[9.5px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          Scoped to
        </span>
        {chips.map((chip) => (
          <span
            key={chip.key}
            className="inline-flex h-6 items-center gap-1 rounded-full border border-border/70 bg-card py-0 pr-1 pl-2 text-[10.5px] font-medium text-foreground"
          >
            {chip.label}
            <button
              type="button"
              onClick={chip.onClear}
              className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={`Clear ${chip.label} filter`}
            >
              <X className="size-2.5" />
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={resetFilters}
          className="ml-1 text-[10.5px] font-semibold text-primary hover:underline"
        >
          Reset all
        </button>
        <span className="ml-auto hidden items-center gap-2 sm:flex">
          <span className="text-[10px] text-muted-foreground tabular-nums">
            {model.projects.length} projects · {model.employees.length} people in scope
          </span>
          <Button
            variant="ghost"
            size="xs"
            className={cn("text-muted-foreground", refreshing && "opacity-60")}
            onClick={() => {
              setRefreshing(true);
              router.refresh();
              window.setTimeout(() => setRefreshing(false), 700);
            }}
          >
            <RefreshCw className={cn("size-3", refreshing && "animate-spin")} />
            Refresh
          </Button>
        </span>
      </div>
    </div>
  );
}

function DashboardFooter() {
  const { model, lastRefreshedAt } = useDashboard();
  // Use the actual last successful refresh time when available; fall back to the
  // dataset's as-of timestamp only after data has been loaded.
  const snapshotIso = lastRefreshedAt ?? (model.asOf && model.projects.length > 0 ? model.asOf : null);
  const snapshotLabel = snapshotIso ? `Snapshot · ${formatDateTime(snapshotIso)}` : "Snapshot unavailable";

  return (
    <footer className="border-t border-border/50 px-4 py-4 sm:px-6 print:hidden">
      <div className="mx-auto flex max-w-[98rem] flex-col gap-1.5 text-[10px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>
          HAN DIGITAL · Operations Command · {snapshotLabel}
        </p>
        <p className="flex items-center gap-1.5">
          <span className="status-dot bg-warning" />
          Demonstration environment — no live customer or employee data.
        </p>
      </div>
    </footer>
  );
}

function AccessDenied() {
  return (
    <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-border/70 bg-card p-6 shadow-[0_1px_0_var(--shadow-light),0_18px_40px_-28px_var(--shadow-dark)]">
      <p className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">Access restricted</p>
      <h1 className="mt-2 font-heading text-xl font-semibold text-foreground">You don&apos;t have permission to view this page</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Your account does not have the required permission for this module. If you need access, contact a Superuser or administrator.
      </p>
    </div>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const [navOpen, setNavOpen] = React.useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading, hasPermission } = useAuth();
  const required = moduleViewKey(pathname);
  const allowed = !required || hasPermission(required);

  // If a logged-in user lands on a forbidden URL, keep them in-app with a clean denied state.
  // (No redirect loop; sidebar already hides unauthorized links.)
  React.useEffect(() => {
    if (!loading && user && required && !allowed) {
      // no-op: render denied panel
    }
  }, [loading, user, required, allowed, router]);

  return (
    <div className="min-h-svh">
      <Sidebar />
      <MobileSidebar open={navOpen} onOpenChange={setNavOpen} />
      <div className="flex min-h-svh flex-col lg:pl-[15.75rem] print:pl-0">
        <Topbar onOpenNav={() => setNavOpen(true)} />
        <ContextBar />
        <main id="main-content" className="flex-1 px-3 py-4 sm:px-5 sm:py-5 print:p-0">
          <div className="mx-auto w-full max-w-[98rem]">{!loading && user && !allowed ? <AccessDenied /> : children}</div>
        </main>
        <DashboardFooter />
      </div>
    </div>
  );
}
