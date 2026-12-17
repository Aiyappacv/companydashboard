"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChevronDown,
  ClipboardCheck,
  Contact,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  LifeBuoy,
  ScrollText,
  Settings,
  TriangleAlert,
  UserCog,
  UserMinus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { RBAC_MODULES } from "@/lib/rbac/modules";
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

const ICONS: Record<string, LucideIcon> = {
  "/": LayoutDashboard,
  "/projects": FolderKanban,
  "/alerts": TriangleAlert,
  "/workforce": Users,
  "/employees": Contact,
  "/exited-employees": UserMinus,
  "/employment-lifecycle": ClipboardCheck,
  "/grading": GraduationCap,
  "/settings": Settings,
  "/users": UserCog,
  "/audit": ScrollText,
};

const SECTION_ORDER = ["Command", "People & capacity", "Workspace", "Admin"] as const;

const SECTIONS: NavSection[] = SECTION_ORDER.map((label) => ({
  label,
  entries: RBAC_MODULES.filter((m) => m.section === label).map((m) => ({
    href: m.route,
    label: m.label,
    icon: ICONS[m.route] || LayoutDashboard,
    badge: (m.route === "/alerts" ? "alerts" : undefined) as NavEntry["badge"],
    description: m.description,
  })),
})).filter((s) => s.entries.length > 0);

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
  const visibleSections = SECTIONS
    .map((section) => ({
      ...section,
      entries: section.entries.filter((e) => {
        const mod = RBAC_MODULES.find((m) => m.route === e.href);
        const viewKey = mod?.viewKey;
        return viewKey ? hasPermission(viewKey) : true;
      }),
    }))
    .filter((section) => section.entries.length > 0);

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
