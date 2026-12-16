"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChartSpline,
  ChevronDown,
  ClipboardCheck,
  Contact,
  FileBarChart,
  FolderKanban,
  Gauge,
  LayoutDashboard,
  LifeBuoy,
  ScrollText,
  Settings,
  Sparkles,
  TriangleAlert,
  UserCog,
  UserMinus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useDashboard } from "@/components/providers/dashboard-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { BrandLockup } from "@/components/dashboard/brand";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";

interface NavEntry {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: "alerts";
  description: string;
  children?: { href: string; label: string; description: string }[];
}

interface NavSection {
  label: string;
  entries: NavEntry[];
}

const SECTIONS: NavSection[] = [
  {
    label: "Command",
    entries: [
      {
        href: "/",
        label: "Overview",
        icon: LayoutDashboard,
        description: "Portfolio health and KPI cockpit",
      },
      {
        href: "/projects",
        label: "Projects",
        icon: FolderKanban,
        description: "Delivery detail and ETA tracking",
      },
      {
        href: "/alerts",
        label: "Alerts & Issues",
        icon: TriangleAlert,
        badge: "alerts",
        description: "Signals, ownership and resolution",
      },
    ],
  },
  {
    label: "People & capacity",
    entries: [
      {
        href: "/workforce",
        label: "Workforce",
        icon: Users,
        description: "FTE, contract and designation mix",
      },
      {
        href: "/employees",
        label: "Employee Directory",
        icon: Contact,
        description: "People profiles and movements",
      },
      {
        href: "/exited-employees",
        label: "Exited Employees",
        icon: UserMinus,
        description: "Exited employee records and import history",
      },
      {
        href: "/employment-lifecycle",
        label: "Employment Lifecycle",
        icon: ClipboardCheck,
        description: "Manager project grading and performance reviews",
      },
      {
        href: "/capacity",
        label: "Capacity Planning",
        icon: Gauge,
        description: "Demand coverage and recommendations",
      },
    ],
  },
  {
    label: "Insight",
    entries: [
      {
        href: "/productivity",
        label: "Productivity Analytics",
        icon: ChartSpline,
        description: "AHT, hours and utilisation trends",
      },
      {
        href: "/reports",
        label: "Reports",
        icon: FileBarChart,
        description: "Exportable operating packs",
      },
    ],
  },
  {
    label: "Workspace",
    entries: [
      {
        href: "/fernly",
        label: "Fernly Workspace",
        icon: Sparkles,
        description: "Integrated project workspace concept",
      },
      {
        href: "/settings",
        label: "Settings",
        icon: Settings,
        description: "Notifications and data controls",
      },
    ],
  },
  {
    label: "Admin",
    entries: [
      {
        href: "/users",
        label: "Users & Roles",
        icon: UserCog,
        description: "User management and permissions",
      },
      {
        href: "/audit",
        label: "Audit Log",
        icon: ScrollText,
        description: "System activity and change history",
      },
    ],
  },
];

function NavRow({
  entry,
  active,
  alertCount,
  onNavigate,
  isChild,
  expanded,
}: {
  entry: NavEntry | { href: string; label: string; description: string };
  active: boolean;
  alertCount: number;
  onNavigate?: () => void;
  isChild?: boolean;
  expanded?: boolean;
}) {
  const Icon = "icon" in entry ? entry.icon : null;
  const hasChildren = !isChild && "children" in entry && Array.isArray((entry as NavEntry).children) && (entry as NavEntry).children!.length > 0;
  const content = (
    <>
      {active ? (
        <span
          aria-hidden
          className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-primary"
        />
      ) : null}
      {Icon ? (
        <Icon
          aria-hidden
          className={cn(
            "size-[15px] shrink-0 transition-colors",
            active ? "text-primary" : "text-muted-foreground/80 group-hover:text-foreground",
          )}
          strokeWidth={active ? 2.1 : 1.8}
        />
      ) : null}
      <span className="truncate">{entry.label}</span>
      {"badge" in entry && entry.badge === "alerts" && alertCount > 0 ? (
        <span
          className={cn(
            "ml-auto grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold tabular-nums",
            alertCount >= 6
              ? "bg-danger/14 text-danger"
              : "bg-warning/18 text-foreground",
          )}
          aria-label={`${alertCount} open alerts`}
        >
          {alertCount}
        </span>
      ) : null}
      {hasChildren ? (
        <ChevronDown
          className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")}
        />
      ) : null}
    </>
  );
  const className = cn(
    "group relative flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[12.5px] font-medium transition-all duration-150",
    isChild && "pl-8 text-[11.5px]",
    active
      ? "bg-card text-foreground shadow-[0_1px_0_var(--shadow-light),0_8px_18px_-14px_var(--shadow-dark)] ring-1 ring-border/70"
      : "text-muted-foreground hover:bg-card/65 hover:text-foreground",
  );
  return (
    <Link
      href={entry.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      title={entry.description}
      className={className}
    >
      {content}
    </Link>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { openAlerts, model } = useDashboard();
  const { user, hasPermission } = useAuth();
  const critical = openAlerts.filter((alert) => alert.severity === "critical").length;
  const needsCapacity = model.plans.filter(
    (plan) => plan.recommendation === "add" || plan.recommendation === "investigate",
  ).length;
  const [expandedKeys, setExpandedKeys] = React.useState<Record<string, boolean>>({});
  const isManagerUser = user?.role === "SUPERUSER" || !!user?.employeeId; // backend enforces manager-role/ownership
  const visibleSections = SECTIONS
    .map((section) => {
      if (section.label === "People & capacity") {
        return {
          ...section,
          entries: section.entries.filter((e) => e.href !== "/employment-lifecycle" || (isManagerUser && hasPermission("evaluations.read"))),
        };
      }
      if (section.label !== "Admin") return section;
      return {
        ...section,
        entries: section.entries.filter((e) => (e.href === "/users" ? hasPermission("users.read") : e.href === "/audit" ? hasPermission("audit.read") : true)),
      };
    })
    .filter((section) => section.entries.length > 0 && (section.label !== "Admin" || hasPermission("users.read") || hasPermission("audit.read")));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[72px] shrink-0 items-center px-3">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex min-w-0 flex-1 items-center rounded-lg focus-visible:outline-offset-4"
          aria-label="HAN DIGITAL Operations Command home"
        >
          <BrandLockup />
        </Link>
      </div>

      <div className="px-3 pb-3">
        <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-card/55 px-2.5 py-2">
          <span className="relative flex size-2 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-50" />
            <span className="relative inline-flex size-2 rounded-full bg-success" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-semibold text-foreground">
              Global Operations
            </p>
            <p className="truncate text-[9.5px] text-muted-foreground">
              {model.projects.length} projects · {model.employees.length} people
            </p>
          </div>
          <span className="rounded border border-warning/40 bg-warning/12 px-1 py-0.5 text-[8px] font-bold tracking-wide text-foreground">
            DEMO
          </span>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1 px-3">
        <nav aria-label="Primary" className="space-y-4 pb-4">
          {visibleSections.map((section, sectionIndex) => (
            <div key={section.label}>
              <p
                className={cn(
                  "mb-1.5 px-2.5 text-[9px] font-semibold tracking-[0.16em] text-muted-foreground/75 uppercase",
                  sectionIndex === 0 && "mt-1",
                )}
              >
                {section.label}
              </p>
              <div className="space-y-0.5">
                {section.entries.map((entry) => {
                  const isParentActive = entry.href === "/"
                    ? pathname === "/"
                    : pathname === entry.href || (entry.children?.some((c) => pathname.startsWith(c.href)) ?? false);
                  const isExpanded = !!expandedKeys[entry.href] || (entry.children?.some((c) => pathname.startsWith(c.href)) ?? false);
                  return (
                    <div key={entry.href}>
                      <NavRow
                        entry={entry}
                        active={isParentActive}
                        alertCount={openAlerts.length}
                        onNavigate={entry.children?.length ? () => { setExpandedKeys((k) => ({ ...k, [entry.href]: true })); onNavigate?.(); } : onNavigate}
                        expanded={isExpanded}
                      />
                      {entry.children && isExpanded ? entry.children.map((child) => (
                        <NavRow
                          key={child.href}
                          entry={child}
                          active={pathname.startsWith(child.href)}
                          alertCount={openAlerts.length}
                          onNavigate={onNavigate}
                          isChild
                        />
                      )) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </ScrollArea>

      <div className="shrink-0 space-y-2 border-t border-border/60 p-3">
        <Link
          href="/alerts"
          onClick={onNavigate}
          className="block rounded-xl border border-border/60 bg-card/60 px-3 py-2.5 transition-colors hover:border-primary/25"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Signal engine
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[10px] font-semibold",
                critical > 0 ? "text-danger" : "text-success",
              )}
            >
              <span
                className={cn(
                  "status-dot",
                  critical > 0 ? "bg-danger" : "bg-success",
                )}
              />
              {critical > 0 ? `${critical} critical` : "Stable"}
            </span>
          </div>
          <p className="mt-1 text-[10.5px] leading-snug text-muted-foreground">
            {openAlerts.length} open signals · {needsCapacity} capacity reviews
          </p>
        </Link>

        <div className="flex items-center justify-between px-1">
          <span className="text-[9px] tracking-wide text-muted-foreground/70">
            v1.0 · FKL-OPS
          </span>
          <Link
            href="/settings"
            onClick={onNavigate}
            className="inline-flex items-center gap-1 text-[9.5px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <LifeBuoy className="size-3" /> Help
          </Link>
        </div>
      </div>
    </div>
  );
}

export function Sidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[15.75rem] flex-col border-r border-sidebar-border bg-sidebar/92 backdrop-blur-xl lg:flex print:hidden">
      <SidebarContent />
    </aside>
  );
}

export function MobileSidebar({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        showCloseButton={false}
        className="w-[17.5rem] border-sidebar-border bg-sidebar p-0 sm:max-w-[17.5rem]"
      >
        <SheetTitle className="sr-only">Primary navigation</SheetTitle>
        <SidebarContent onNavigate={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
