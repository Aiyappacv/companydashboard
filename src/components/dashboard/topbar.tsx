"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@/components/providers/theme-provider";
import {
  Bell,
  ChevronDown,
  CircleHelp,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { AvatarChip } from "@/components/dashboard/avatar";
import { FreshnessIndicator } from "@/components/dashboard/demo-badge";
import { LiveDateTime } from "@/components/dashboard/live-date-time";
import { DateRangeSelect, FilterPopover } from "@/components/dashboard/filter-controls";
import { BrandMark } from "@/components/dashboard/brand";
import { SeverityBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { formatDateTime } from "@/lib/utils/date";
import { cn } from "@/lib/utils";

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Switch to ${dark ? "light" : "dark"} theme`}
      title={`Switch to ${dark ? "light" : "dark"} theme`}
      onClick={() => setTheme(dark ? "light" : "dark")}
      className="text-muted-foreground hover:text-foreground"
    >
      {dark ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />}
    </Button>
  );
}

function SearchField() {
  const router = useRouter();
  const { filters, setFilters } = useDashboard();
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <form
      role="search"
      className="relative hidden w-full max-w-[19rem] md:block"
      onSubmit={(event) => {
        event.preventDefault();
        if (filters.search.trim()) router.push("/workforce");
      }}
    >
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={inputRef}
        type="search"
        value={filters.search}
        onChange={(event) => setFilters({ search: event.target.value })}
        placeholder="Search people, clients, projects…"
        aria-label="Search people, clients and projects"
        className="h-8 w-full rounded-lg border-border/70 bg-card/60 pr-14 pl-8 text-xs shadow-none placeholder:text-muted-foreground/80 focus-visible:bg-card [&::-webkit-search-cancel-button]:hidden"
      />
      {filters.search ? (
        <button
          type="button"
          onClick={() => setFilters({ search: "" })}
          className="absolute top-1/2 right-8 grid size-4 -translate-y-1/2 place-items-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
          aria-label="Clear search"
        >
          <X className="size-2.5" />
        </button>
      ) : null}
      <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border/80 bg-muted/70 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
        ⌘K
      </kbd>
    </form>
  );
}

function MobileSearch() {
  const [open, setOpen] = React.useState(false);
  const { filters, setFilters } = useDashboard();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground md:hidden"
        aria-label="Open search"
        onClick={() => setOpen(true)}
      >
        <Search aria-hidden className="size-4" />
      </Button>
      <DialogContent
        showCloseButton={false}
        className="top-20 translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <div className="flex items-center gap-2 border-b border-border/70 px-3">
          <Search aria-hidden className="size-4 text-muted-foreground" />
          <Input
            autoFocus
            value={filters.search}
            onChange={(event) => setFilters({ search: event.target.value })}
            placeholder="Search projects, clients, people…"
            aria-label="Search projects, clients and people"
            className="h-11 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
          <Button variant="ghost" size="icon-xs" onClick={() => setOpen(false)} aria-label="Close search">
            <X className="size-3.5" />
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 text-[11px] text-muted-foreground">
          <span>Search applies to every view.</span>
          <button
            type="button"
            className="font-semibold text-primary"
            onClick={() => {
              setOpen(false);
            }}
          >
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NotificationMenu() {
  const { openAlerts, alerts, systemAlerts, acknowledgeAlert } = useDashboard();
  const { user } = useAuth();
  const isSuperuser = user?.role === "SUPERUSER";
  // Workforce Dump stale notifications are Superuser-only system alerts.
  const systemBellAlerts = isSuperuser
    ? systemAlerts.filter((alert) => alert.status !== "resolved" && alert.status !== "acknowledged")
    : [];
  // Contract alerts remain in the bell; system alerts are shown separately.
  const contractBellAlerts = openAlerts;
  const bellAlerts = [...systemBellAlerts, ...contractBellAlerts];
  const critical = bellAlerts.filter(
    (alert) => alert.severity === "critical" || alert.severity === "high",
  ).length;
  const recent = bellAlerts.slice(0, 4);
  const visibleTotal = alerts.length + (isSuperuser ? systemAlerts.length : 0);

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="relative text-muted-foreground hover:text-foreground"
            aria-label={`Notifications, ${bellAlerts.length} open`}
          />
        }
      >
        <Bell aria-hidden className="size-4" />
        {bellAlerts.length > 0 ? (
          <span
            className={cn(
              "absolute -top-0.5 -right-0.5 grid size-4 min-w-4 place-items-center rounded-full px-0.5 text-[8.5px] font-bold text-white ring-2 ring-background",
              critical > 0 ? "bg-danger" : "bg-warning text-foreground",
            )}
          >
            {bellAlerts.length}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[21rem] gap-0 p-0">
        <div className="flex items-start justify-between gap-2 px-3.5 pt-3 pb-2">
          <div>
            <p className="font-heading text-[13px] font-semibold">Signal inbox</p>
            <p className="text-[10.5px] text-muted-foreground">
              {bellAlerts.length} open · {critical} critical · {visibleTotal} total
            </p>
          </div>
          <span className="rounded-full border border-warning/40 bg-warning/12 px-1.5 py-0.5 text-[8px] font-bold tracking-wide">
            DEMO
          </span>
        </div>
        <div className="max-h-[19rem] overflow-y-auto border-y border-border/60">
          {recent.length === 0 ? (
            <p className="px-3.5 py-6 text-center text-xs text-muted-foreground">
              No open signals for this filter set.
            </p>
          ) : (
            recent.map((alert) => {
              const staleWorkforceAlert = alert.audience === "SUPERUSER";
              if (staleWorkforceAlert) {
                return (
                  <div
                    key={alert.id}
                    className="border-b border-border/40 bg-danger/5 px-3.5 py-2.5 last:border-b-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <SeverityBadge severity={alert.severity} />
                        <span className="rounded-full bg-danger/10 px-1.5 py-0.5 text-[9px] font-semibold text-danger">
                          Superuser alert
                        </span>
                      </div>
                      <span className="text-[9.5px] text-muted-foreground">
                        {formatDateTime(alert.detectedAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-snug font-medium">{alert.title}</p>
                    <p className="mt-1 whitespace-pre-line text-[10.5px] leading-snug text-muted-foreground">
                      {alert.description}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <Link href="/employees" className="text-[10px] font-semibold text-primary hover:underline">
                        Open Workforce Dump
                      </Link>
                      <button
                        type="button"
                        onClick={() => void acknowledgeAlert(alert.id)}
                        className="rounded-md border border-border/70 bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                      >
                        Mark as read
                      </button>
                    </div>
                  </div>
                );
              }
              const noticeAlert = alert as typeof alert & { sourceType?: string; employeeId?: string; noticeCategory?: string; daysRemaining?: number; endDate?: string };
              const href = noticeAlert.sourceType === "notice_expiry"
                ? `/workforce?notice=1&employeeId=${encodeURIComponent(noticeAlert.employeeId || "")}`
                : "/alerts";
              const noticeLabel = noticeAlert.noticeCategory === "critical" ? "Critical 0-7d"
                : noticeAlert.noticeCategory === "warning" ? "Warning 8-14d"
                : noticeAlert.noticeCategory === "normal" ? "Sufficient 15+d"
                : null;
              const noticeClass = noticeAlert.noticeCategory === "critical" ? "bg-danger/10 text-danger ring-danger/25"
                : noticeAlert.noticeCategory === "warning" ? "bg-warning/15 text-foreground ring-warning/35"
                : noticeAlert.noticeCategory === "normal" ? "bg-success/12 text-success ring-success/25"
                : "bg-muted/60 text-muted-foreground ring-border";
              return (
              <Link
                key={alert.id}
                href={href}
                className="block border-b border-border/40 px-3.5 py-2.5 last:border-b-0 hover:bg-muted/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <SeverityBadge severity={alert.severity} />
                    {noticeLabel && <span className={cn("inline-flex rounded-full px-1.5 py-0.5 text-[9px] font-semibold ring-1 ring-inset", noticeClass)}>{noticeLabel}</span>}
                  </div>
                  <span className="text-[9.5px] text-muted-foreground">
                    {formatDateTime(alert.detectedAt)}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug font-medium">
                  {alert.title}
                </p>
                <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                  {alert.owner} · {alert.metric}{noticeAlert.endDate ? ` · End ${noticeAlert.endDate}` : ""}
                </p>
              </Link>
              );
            })
          )}
        </div>
        <div className="p-1.5">
          <Link
            href="/alerts"
            className="flex h-8 items-center justify-center rounded-md text-[11.5px] font-semibold text-primary hover:bg-primary/8"
          >
            Open alert centre
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ProfileMenu() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const name = user?.fullName ?? "User";
  const role = user?.role === "SUPERUSER" ? "Superuser" : user?.role === "ADMIN" ? "Admin" : "Viewer";
  const email = user?.email ?? "";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className="h-8 gap-1.5 rounded-full py-0 pr-1 pl-1 sm:pr-2"
            aria-label="Account menu"
          />
        }
      >
        <AvatarChip name={name} tint="#c8e7d3" size="sm" />
        <span className="hidden text-left leading-tight xl:block">
          <span className="block text-[11.5px] font-semibold">{name}</span>
          <span className="block text-[9.5px] text-muted-foreground">{role}</span>
        </span>
        <ChevronDown aria-hidden className="hidden size-3 text-muted-foreground sm:block" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2 py-1.5">
            <AvatarChip name={name} tint="#c8e7d3" size="sm" />
            <span className="min-w-0">
              <span className="block truncate text-[12px] font-semibold">{name}</span>
              <span className="block truncate text-[10px] text-muted-foreground">
                {email}
              </span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/settings")}>
          <UserRound /> Profile & preferences
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/settings")}>
          <Settings /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/fernly")}>
          <Sparkles /> Fernly workspace
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/reports")}>
          <CircleHelp /> Reports & definitions
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => { void logout(); }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Topbar({ onOpenNav }: { onOpenNav: () => void }) {
  const { model, filters, setFilters, lastRefreshedAt, loading } = useDashboard();

  return (
    <header className="glass-bar sticky top-0 z-20 border-b border-border/60 print:hidden">
      <div className="flex h-16 items-center gap-2 px-3 sm:px-5">
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground lg:hidden"
          onClick={onOpenNav}
          aria-label="Open navigation"
        >
          <Menu aria-hidden className="size-4.5" />
        </Button>

        <Link href="/workforce" className="flex min-w-0 items-center lg:hidden" aria-label="HAN DIGITAL home">
          <BrandMark className="h-9 max-w-[170px] px-0.5" logoClassName="h-full w-auto max-w-full" />
        </Link>

        <div className="hidden items-center gap-2 md:flex">
          <SearchField />
          {filters.search ? (
            <button
              type="button"
              onClick={() => setFilters({ search: "" })}
              className="text-[10px] font-medium text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          ) : null}
        </div>

        <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-1.5">
          <div className="mr-1 hidden min-w-0 items-center gap-2 lg:flex">
            <LiveDateTime />
            <span className="hidden text-muted-foreground/35 xl:inline" aria-hidden>·</span>
            <FreshnessIndicator
              asOf={model.projects.length > 0 ? model.asOf : null}
              refreshedAt={lastRefreshedAt}
              isRefreshing={loading}
              className="hidden xl:flex"
            />
          </div>
          <div className="mr-1 flex min-w-0 items-center lg:hidden">
            <LiveDateTime className="max-w-[9.5rem] sm:max-w-none" />
          </div>
          <MobileSearch />
          <div className="hidden sm:block">
            <DateRangeSelect />
          </div>
          <FilterPopover />
          <NotificationMenu />
          <ThemeToggle />
          <ProfileMenu />
        </div>
      </div>
    </header>
  );
}
