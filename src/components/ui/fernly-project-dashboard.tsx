"use client";

import * as React from "react";
import {
  Activity,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  Clock3,
  Filter,
  LayoutGrid,
  ListTodo,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from "lucide-react";

export type FernlyProjectDashboardProps = {
  accent?: string;
  workspaceName?: string;
  userName?: string;
  theme?: "light" | "dark";
  className?: string;
};

type TaskStatus = "todo" | "in-progress" | "blocked" | "done";
type TaskPriority = "High" | "Medium" | "Low";
type ViewMode = "board" | "list";

type Task = {
  id: string;
  title: string;
  owner: string;
  due: string;
  status: TaskStatus;
  priority: TaskPriority;
  estimate: string;
  track: "Design" | "Engineering" | "Content" | "QA";
};

type Milestone = {
  id: string;
  title: string;
  date: string;
  progress: number;
  note: string;
};

type ActivityItem = {
  id: string;
  actor: string;
  action: string;
  target: string;
  time: string;
};

type Deliverable = {
  id: string;
  label: string;
  value: number;
  detail: string;
};

const DEFAULT_TASKS: Task[] = [
  {
    id: "t1",
    title: "Finalize onboarding flow wireframes",
    owner: "Maya",
    due: "Today",
    status: "in-progress",
    priority: "High",
    estimate: "4h",
    track: "Design",
  },
  {
    id: "t2",
    title: "Implement project timeline component",
    owner: "Arjun",
    due: "Tomorrow",
    status: "todo",
    priority: "High",
    estimate: "6h",
    track: "Engineering",
  },
  {
    id: "t3",
    title: "QA pass for billing edge cases",
    owner: "Rhea",
    due: "Dec 4",
    status: "blocked",
    priority: "Medium",
    estimate: "3h",
    track: "QA",
  },
  {
    id: "t4",
    title: "Publish release notes draft",
    owner: "Noah",
    due: "Dec 5",
    status: "todo",
    priority: "Low",
    estimate: "2h",
    track: "Content",
  },
  {
    id: "t5",
    title: "Audit accessibility for dashboard cards",
    owner: "Maya",
    due: "Dec 3",
    status: "in-progress",
    priority: "Medium",
    estimate: "5h",
    track: "Design",
  },
  {
    id: "t6",
    title: "Ship activity feed performance fixes",
    owner: "Arjun",
    due: "Yesterday",
    status: "done",
    priority: "High",
    estimate: "3h",
    track: "Engineering",
  },
];

const MILESTONES: Milestone[] = [
  { id: "m1", title: "Discovery locked", date: "Nov 18", progress: 100, note: "Scope approved" },
  { id: "m2", title: "Design system handoff", date: "Nov 28", progress: 82, note: "Tokens in review" },
  { id: "m3", title: "Beta build", date: "Dec 10", progress: 54, note: "Core flows ready" },
  { id: "m4", title: "Client launch", date: "Dec 20", progress: 18, note: "Launch checklist active" },
];

const TEAM = [
  { name: "Maya Chen", role: "Design Lead", initials: "MC", load: 72 },
  { name: "Arjun Patel", role: "Frontend", initials: "AP", load: 84 },
  { name: "Rhea Singh", role: "QA", initials: "RS", load: 61 },
  { name: "Noah Kim", role: "Content", initials: "NK", load: 48 },
];

const ACTIVITY: ActivityItem[] = [
  { id: "a1", actor: "Maya", action: "updated", target: "onboarding wireframes", time: "12m ago" },
  { id: "a2", actor: "Arjun", action: "completed", target: "activity feed performance fixes", time: "48m ago" },
  { id: "a3", actor: "Rhea", action: "flagged", target: "billing edge case regression", time: "2h ago" },
  { id: "a4", actor: "Noah", action: "drafted", target: "release notes v1.4", time: "Yesterday" },
];

const DELIVERABLES: Deliverable[] = [
  { id: "d1", label: "Product design", value: 78, detail: "34/44 screens" },
  { id: "d2", label: "Frontend implementation", value: 63, detail: "19/30 tickets" },
  { id: "d3", label: "QA coverage", value: 52, detail: "26/50 cases" },
  { id: "d4", label: "Launch readiness", value: 41, detail: "9/22 checks" },
];

const WEEKLY_VELOCITY = [38, 52, 47, 61, 58, 72, 69];

function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

function clamp(n: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, n));
}

function hexToRgb(hex: string): [number, number, number] | null {
  const normalized = hex.replace("#", "").trim();
  if (![3, 6].includes(normalized.length)) return null;
  const full = normalized.length === 3 ? normalized.split("").map((c) => c + c).join("") : normalized;
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return null;
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgba(hex: string, alpha: number) {
  const rgb = hexToRgb(hex);
  if (!rgb) return `rgba(87, 96, 106, ${alpha})`;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function statusLabel(status: TaskStatus) {
  switch (status) {
    case "todo":
      return "To do";
    case "in-progress":
      return "In progress";
    case "blocked":
      return "Blocked";
    case "done":
      return "Done";
  }
}

function priorityTone(priority: TaskPriority, dark: boolean) {
  if (priority === "High") return dark ? "text-rose-300 bg-rose-400/10 border-rose-400/20" : "text-rose-700 bg-rose-50 border-rose-200";
  if (priority === "Medium") return dark ? "text-amber-300 bg-amber-400/10 border-amber-400/20" : "text-amber-700 bg-amber-50 border-amber-200";
  return dark ? "text-emerald-300 bg-emerald-400/10 border-emerald-400/20" : "text-emerald-700 bg-emerald-50 border-emerald-200";
}

function statusTone(status: TaskStatus, dark: boolean) {
  switch (status) {
    case "done":
      return dark ? "text-emerald-300 bg-emerald-400/10 border-emerald-400/20" : "text-emerald-700 bg-emerald-50 border-emerald-200";
    case "in-progress":
      return dark ? "text-sky-300 bg-sky-400/10 border-sky-400/20" : "text-sky-700 bg-sky-50 border-sky-200";
    case "blocked":
      return dark ? "text-rose-300 bg-rose-400/10 border-rose-400/20" : "text-rose-700 bg-rose-50 border-rose-200";
    default:
      return dark ? "text-slate-300 bg-white/5 border-white/10" : "text-slate-700 bg-slate-100 border-slate-200";
  }
}

function Sparkline({ values, accent, dark }: { values: number[]; accent: string; dark: boolean }) {
  const width = 240;
  const height = 72;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - ((v - min) / range) * (height - 12) - 6;
      return `${x},${y}`;
    })
    .join(" ");
  const area = `0,${height} ${points} ${width},${height}`;
  const gradientId = React.useId();
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-20 w-full" role="img" aria-label="Weekly velocity trend">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polyline points={area} fill={`url(#${gradientId})`} stroke="none" />
      <polyline
        points={points}
        fill="none"
        stroke={accent}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {values.map((v, i) => {
        const x = (i / (values.length - 1)) * width;
        const y = height - ((v - min) / range) * (height - 12) - 6;
        return <circle key={i} cx={x} cy={y} r={i === values.length - 1 ? 4 : 2.5} fill={i === values.length - 1 ? accent : dark ? "#0f172a" : "#fff"} stroke={accent} strokeWidth="2" />;
      })}
    </svg>
  );
}

function ProgressRing({ value, accent, dark }: { value: number; accent: string; dark: boolean }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const offset = c - (clamp(value) / 100) * c;
  return (
    <div className="relative size-24 shrink-0">
      <svg viewBox="0 0 80 80" className="size-24 -rotate-90" aria-hidden="true">
        <circle cx="40" cy="40" r={r} stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"} strokeWidth="8" fill="none" />
        <circle
          cx="40"
          cy="40"
          r={r}
          stroke={accent}
          strokeWidth="8"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 500ms ease" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <div className="text-center">
          <div className={cx("text-lg font-semibold tracking-tight", dark ? "text-white" : "text-slate-900")}>{Math.round(value)}%</div>
          <div className={cx("text-[10px] uppercase tracking-[0.18em]", dark ? "text-slate-400" : "text-slate-500")}>Done</div>
        </div>
      </div>
    </div>
  );
}

export function FernlyProjectDashboard({
  accent = "#4f46e5",
  workspaceName = "Fernly Launch Workspace",
  userName = "Alex Morgan",
  theme = "light",
  className,
}: FernlyProjectDashboardProps) {
  const dark = theme === "dark";
  const [tasks, setTasks] = React.useState<Task[]>(DEFAULT_TASKS);
  const [query, setQuery] = React.useState("");
  const [view, setView] = React.useState<ViewMode>("list");
  const [statusFilter, setStatusFilter] = React.useState<"all" | TaskStatus>("all");

  const filteredTasks = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((task) => {
      const matchesQuery =
        !q ||
        task.title.toLowerCase().includes(q) ||
        task.owner.toLowerCase().includes(q) ||
        task.track.toLowerCase().includes(q) ||
        task.priority.toLowerCase().includes(q);
      const matchesStatus = statusFilter === "all" || task.status === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [tasks, query, statusFilter]);

  const completedCount = tasks.filter((t) => t.status === "done").length;
  const progress = tasks.length ? (completedCount / tasks.length) * 100 : 0;
  const openCount = tasks.length - completedCount;
  const blockedCount = tasks.filter((t) => t.status === "blocked").length;
  const dueSoonCount = tasks.filter((t) => t.status !== "done" && ["Today", "Tomorrow", "Yesterday"].includes(t.due)).length;

  const toggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((task) =>
        task.id === id
          ? { ...task, status: task.status === "done" ? "todo" : "done" }
          : task,
      ),
    );
  };

  const boardColumns: Array<{ key: TaskStatus; title: string }> = [
    { key: "todo", title: "To do" },
    { key: "in-progress", title: "In progress" },
    { key: "blocked", title: "Blocked" },
    { key: "done", title: "Done" },
  ];

  const shell = dark
    ? "bg-slate-950 text-slate-100 border-white/10"
    : "bg-[#f6f7fb] text-slate-900 border-slate-200/80";
  const panel = dark
    ? "bg-white/[0.04] border-white/10 shadow-[0_1px_0_rgba(255,255,255,0.04)]"
    : "bg-white/90 border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
  const muted = dark ? "text-slate-400" : "text-slate-500";
  const subtle = dark ? "bg-white/[0.03] border-white/10" : "bg-slate-50/80 border-slate-200/80";
  const inputCls = dark
    ? "bg-white/[0.04] border-white/10 text-slate-100 placeholder:text-slate-500 focus:border-white/20 focus:ring-white/10"
    : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-slate-300 focus:ring-slate-200";

  return (
    <section
      className={cx("w-full overflow-hidden rounded-[28px] border", shell, className)}
      style={{ "--fernly-accent": accent } as React.CSSProperties}
      aria-label={`${workspaceName} project dashboard`}
    >
      <div
        className="border-b px-5 py-5 sm:px-6"
        style={{
          borderColor: dark ? "rgba(255,255,255,0.08)" : "rgba(148,163,184,0.2)",
          background: dark
            ? `radial-gradient(1200px 280px at 10% -20%, ${rgba(accent, 0.22)}, transparent 55%), linear-gradient(180deg, rgba(255,255,255,0.03), rgba(255,255,255,0))`
            : `radial-gradient(1200px 280px at 10% -20%, ${rgba(accent, 0.16)}, transparent 55%), linear-gradient(180deg, rgba(255,255,255,0.9), rgba(255,255,255,0.55))`,
        }}
      >
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-3xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium tracking-[0.18em] uppercase" style={{ borderColor: rgba(accent, 0.25), color: accent, backgroundColor: rgba(accent, dark ? 0.12 : 0.08) }}>
              <Sparkles className="size-3.5" aria-hidden="true" />
              Fernly workspace
            </div>
            <h2 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">
              {workspaceName}
            </h2>
            <p className={cx("mt-2 max-w-2xl text-sm leading-6 sm:text-[15px]", muted)}>
              Welcome back, {userName}. Track delivery momentum, unblock the team, and keep launch milestones aligned in one workspace.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:w-[520px]">
            {[
              { label: "Completion", value: `${Math.round(progress)}%`, icon: Target },
              { label: "Open tasks", value: String(openCount), icon: ListTodo },
              { label: "Blocked", value: String(blockedCount), icon: Activity },
              { label: "Due soon", value: String(dueSoonCount), icon: CalendarClock },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} className={cx("rounded-2xl border px-3.5 py-3", panel)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={cx("text-[11px] font-medium uppercase tracking-[0.16em]", muted)}>{stat.label}</span>
                    <Icon className="size-4" style={{ color: accent }} aria-hidden="true" />
                  </div>
                  <div className="mt-2 text-xl font-semibold tracking-tight">{stat.value}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-4 sm:p-5 xl:grid-cols-[1.55fr_1fr]">
        <div className="space-y-4">
          <div className={cx("rounded-2xl border p-4 sm:p-5", panel)}>
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
              <ProgressRing value={progress} accent={accent} dark={dark} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className={cx("text-[11px] font-medium uppercase tracking-[0.18em]", muted)}>Project health</p>
                  <span className="rounded-full px-2.5 py-1 text-[11px] font-medium" style={{ color: accent, backgroundColor: rgba(accent, dark ? 0.14 : 0.1) }}>
                    On track for Dec 20
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-semibold tracking-tight">Launch readiness is building steadily</h3>
                <p className={cx("mt-1 text-sm leading-6", muted)}>
                  {completedCount} of {tasks.length} tasks complete. Focus this week is clearing QA blockers and finishing the beta build milestone.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {[
                    { label: "ETA confidence", value: "92%", detail: "Stable velocity" },
                    { label: "Sprint burn", value: "74%", detail: "Day 8 of 10" },
                    { label: "Risk level", value: blockedCount > 0 ? "Moderate" : "Low", detail: `${blockedCount} blocker${blockedCount === 1 ? "" : "s"}` },
                  ].map((item) => (
                    <div key={item.label} className={cx("rounded-xl border px-3 py-2.5", subtle)}>
                      <div className={cx("text-[11px] uppercase tracking-[0.16em]", muted)}>{item.label}</div>
                      <div className="mt-1 text-sm font-semibold">{item.value}</div>
                      <div className={cx("text-xs", muted)}>{item.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className={cx("rounded-2xl border p-4 sm:p-5", panel)}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className={cx("text-[11px] font-medium uppercase tracking-[0.18em]", muted)}>Tasks</p>
                <h3 className="mt-1 text-lg font-semibold tracking-tight">Execution board</h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className={cx("inline-flex rounded-xl border p-1", subtle)}>
                  {([
                    { value: "list", label: "List", icon: ListTodo },
                    { value: "board", label: "Board", icon: LayoutGrid },
                  ] as const).map((option) => {
                    const Icon = option.icon;
                    const active = view === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setView(option.value)}
                        className={cx(
                          "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
                          active ? "text-white shadow-sm" : dark ? "text-slate-300 hover:text-white" : "text-slate-600 hover:text-slate-900",
                        )}
                        style={active ? { backgroundColor: accent } : undefined}
                        aria-pressed={active}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 md:flex-row">
              <label className="relative block flex-1">
                <span className="sr-only">Search tasks</span>
                <Search className={cx("pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2", muted)} aria-hidden="true" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search tasks, owners, track..."
                  className={cx("h-10 w-full rounded-xl border pl-9 pr-3 text-sm outline-none ring-0 transition focus:ring-4", inputCls)}
                />
              </label>
              <label className="relative block md:w-52">
                <span className="sr-only">Filter by status</span>
                <Filter className={cx("pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2", muted)} aria-hidden="true" />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "all" | TaskStatus)}
                  className={cx("h-10 w-full appearance-none rounded-xl border pl-9 pr-9 text-sm outline-none transition focus:ring-4", inputCls)}
                >
                  <option value="all">All statuses</option>
                  <option value="todo">To do</option>
                  <option value="in-progress">In progress</option>
                  <option value="blocked">Blocked</option>
                  <option value="done">Done</option>
                </select>
                <ChevronDownIcon className={cx("pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2", muted)} />
              </label>
            </div>

            <div className="mt-4" aria-live="polite">
              {filteredTasks.length === 0 ? (
                <div className={cx("rounded-xl border border-dashed px-4 py-10 text-center", subtle)}>
                  <p className="text-sm font-medium">No tasks match your filter</p>
                  <p className={cx("mt-1 text-sm", muted)}>Try a different search term or status.</p>
                </div>
              ) : view === "list" ? (
                <div className="space-y-2">
                  {filteredTasks.map((task) => {
                    const done = task.status === "done";
                    return (
                      <div key={task.id} className={cx("group rounded-xl border px-3 py-3 transition sm:px-4", subtle, dark ? "hover:bg-white/[0.05]" : "hover:bg-white")}>
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            onClick={() => toggleTask(task.id)}
                            className={cx("mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-4", dark ? "border-white/15 focus-visible:ring-white/10" : "border-slate-300 focus-visible:ring-slate-200")}
                            style={done ? { backgroundColor: accent, borderColor: accent, color: "#fff" } : { color: accent }}
                            aria-label={done ? `Mark ${task.title} as incomplete` : `Mark ${task.title} as complete`}
                            aria-pressed={done}
                          >
                            {done ? <CheckCircle2 className="size-4" aria-hidden="true" /> : <Circle className="size-4" aria-hidden="true" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                              <div className="min-w-0">
                                <p className={cx("text-sm font-medium leading-6", done && "line-through opacity-60")}>{task.title}</p>
                                <div className={cx("mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs", muted)}>
                                  <span>{task.owner}</span>
                                  <span>•</span>
                                  <span>{task.track}</span>
                                  <span>•</span>
                                  <span>{task.estimate}</span>
                                  <span>•</span>
                                  <span>Due {task.due}</span>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={cx("inline-flex rounded-full border px-2 py-1 text-[11px] font-medium", priorityTone(task.priority, dark))}>{task.priority}</span>
                                <span className={cx("inline-flex rounded-full border px-2 py-1 text-[11px] font-medium", statusTone(task.status, dark))}>{statusLabel(task.status)}</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
                  {boardColumns.map((column) => {
                    const columnTasks = filteredTasks.filter((t) => t.status === column.key);
                    return (
                      <div key={column.key} className={cx("rounded-xl border p-3", subtle)}>
                        <div className="mb-3 flex items-center justify-between">
                          <h4 className="text-sm font-semibold">{column.title}</h4>
                          <span className={cx("rounded-full px-2 py-0.5 text-[11px] font-medium", dark ? "bg-white/6 text-slate-300" : "bg-slate-200/70 text-slate-600")}>{columnTasks.length}</span>
                        </div>
                        <div className="space-y-2">
                          {columnTasks.map((task) => {
                            const done = task.status === "done";
                            return (
                              <div key={task.id} className={cx("rounded-lg border p-3", dark ? "bg-slate-950/30 border-white/8" : "bg-white border-slate-200/80")}>
                                <div className="flex items-start gap-2">
                                  <button
                                    type="button"
                                    onClick={() => toggleTask(task.id)}
                                    className={cx("mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-4", dark ? "border-white/15 focus-visible:ring-white/10" : "border-slate-300 focus-visible:ring-slate-200")}
                                    style={done ? { backgroundColor: accent, borderColor: accent, color: "#fff" } : { color: accent }}
                                    aria-label={done ? `Mark ${task.title} as incomplete` : `Mark ${task.title} as complete`}
                                    aria-pressed={done}
                                  >
                                    {done ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : <Circle className="size-3.5" aria-hidden="true" />}
                                  </button>
                                  <div className="min-w-0">
                                    <p className={cx("text-sm font-medium leading-5", done && "line-through opacity-60")}>{task.title}</p>
                                    <p className={cx("mt-1 text-xs", muted)}>{task.owner} · {task.due}</p>
                                  </div>
                                </div>
                                <div className="mt-3 flex items-center justify-between gap-2">
                                  <span className={cx("inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium", priorityTone(task.priority, dark))}>{task.priority}</span>
                                  <span className={cx("text-[11px]", muted)}>{task.track}</span>
                                </div>
                              </div>
                            );
                          })}
                          {columnTasks.length === 0 && <p className={cx("px-1 py-4 text-center text-xs", muted)}>No tasks</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className={cx("rounded-2xl border p-4 sm:p-5", panel)}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className={cx("text-[11px] font-medium uppercase tracking-[0.18em]", muted)}>Milestones</p>
                <h3 className="mt-1 text-lg font-semibold tracking-tight">Delivery timeline</h3>
              </div>
              <span className={cx("rounded-full border px-2.5 py-1 text-[11px] font-medium", subtle)}>4 milestones</span>
            </div>
            <div className="mt-4 space-y-4">
              {MILESTONES.map((m, i) => (
                <div key={m.id} className="relative pl-6">
                  {i !== MILESTONES.length - 1 && (
                    <span className="absolute left-[7px] top-5 h-[calc(100%+2px)] w-px" style={{ backgroundColor: dark ? "rgba(255,255,255,0.1)" : "rgba(148,163,184,0.35)" }} aria-hidden="true" />
                  )}
                  <span className="absolute left-0 top-1.5 size-3.5 rounded-full border-2" style={{ borderColor: accent, backgroundColor: m.progress === 100 ? accent : dark ? "#0f172a" : "#fff" }} aria-hidden="true" />
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">{m.title}</p>
                      <p className={cx("text-xs", muted)}>{m.note}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-medium">{m.date}</p>
                      <p className={cx("text-[11px]", muted)}>{m.progress}%</p>
                    </div>
                  </div>
                  <div className={cx("mt-2 h-1.5 overflow-hidden rounded-full", dark ? "bg-white/8" : "bg-slate-200/80")} role="progressbar" aria-label={`${m.title} progress`} aria-valuenow={m.progress} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full" style={{ width: `${m.progress}%`, backgroundColor: accent }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={cx("rounded-2xl border p-4 sm:p-5", panel)}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className={cx("text-[11px] font-medium uppercase tracking-[0.18em]", muted)}>Team</p>
                <h3 className="mt-1 text-lg font-semibold tracking-tight">Capacity snapshot</h3>
              </div>
              <Users className="size-4" style={{ color: accent }} aria-hidden="true" />
            </div>
            <div className="mt-4 space-y-3">
              {TEAM.map((member) => (
                <div key={member.name} className="flex items-center gap-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold" style={{ backgroundColor: rgba(accent, dark ? 0.18 : 0.12), color: accent }} aria-hidden="true">
                    {member.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium">{member.name}</p>
                      <span className={cx("text-xs", muted)}>{member.load}%</span>
                    </div>
                    <p className={cx("text-xs", muted)}>{member.role}</p>
                    <div className={cx("mt-1.5 h-1.5 overflow-hidden rounded-full", dark ? "bg-white/8" : "bg-slate-200/80")} role="progressbar" aria-label={`${member.name} workload`} aria-valuenow={member.load} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full rounded-full" style={{ width: `${member.load}%`, backgroundColor: member.load > 80 ? "#f59e0b" : accent }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={cx("rounded-2xl border p-4 sm:p-5", panel)}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className={cx("text-[11px] font-medium uppercase tracking-[0.18em]", muted)}>Velocity</p>
                <h3 className="mt-1 text-lg font-semibold tracking-tight">7-day throughput</h3>
              </div>
              <div className="flex items-center gap-1 text-xs font-medium text-emerald-500">
                <TrendingUp className="size-4" aria-hidden="true" />
                +12%
              </div>
            </div>
            <div className="mt-3">
              <Sparkline values={WEEKLY_VELOCITY} accent={accent} dark={dark} />
            </div>
            <div className={cx("mt-1 flex items-center justify-between text-[11px]", muted)}>
              <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 px-4 pb-4 sm:px-5 sm:pb-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className={cx("rounded-2xl border p-4 sm:p-5", panel)}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className={cx("text-[11px] font-medium uppercase tracking-[0.18em]", muted)}>Deliverables</p>
              <h3 className="mt-1 text-lg font-semibold tracking-tight">Progress by workstream</h3>
            </div>
            <ArrowUpRight className="size-4" style={{ color: accent }} aria-hidden="true" />
          </div>
          <div className="mt-4 space-y-4">
            {DELIVERABLES.map((item) => (
              <div key={item.id}>
                <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium">{item.label}</p>
                    <p className={cx("text-xs", muted)}>{item.detail}</p>
                  </div>
                  <span className="font-semibold" style={{ color: accent }}>{item.value}%</span>
                </div>
                <div className={cx("h-2.5 overflow-hidden rounded-full", dark ? "bg-white/8" : "bg-slate-200/80")} role="progressbar" aria-label={`${item.label} progress`} aria-valuenow={item.value} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${item.value}%`, background: `linear-gradient(90deg, ${rgba(accent, 0.75)}, ${accent})` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className={cx("rounded-2xl border p-4 sm:p-5", panel)}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className={cx("text-[11px] font-medium uppercase tracking-[0.18em]", muted)}>Activity</p>
              <h3 className="mt-1 text-lg font-semibold tracking-tight">Recent updates</h3>
            </div>
            <Clock3 className="size-4" style={{ color: accent }} aria-hidden="true" />
          </div>
          <div className="mt-4 space-y-4">
            {ACTIVITY.map((item, i) => (
              <div key={item.id} className="flex gap-3">
                <div className="relative flex flex-col items-center">
                  <span className="mt-1 size-2.5 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
                  {i !== ACTIVITY.length - 1 && <span className={cx("mt-1 w-px flex-1", dark ? "bg-white/10" : "bg-slate-200")} aria-hidden="true" />}
                </div>
                <div className="min-w-0 pb-1">
                  <p className="text-sm leading-6">
                    <span className="font-medium">{item.actor}</span>{" "}
                    <span className={muted}>{item.action}</span>{" "}
                    <span className="font-medium">{item.target}</span>
                  </p>
                  <p className={cx("text-xs", muted)}>{item.time}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className={className}>
      <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
    </svg>
  );
}

export default FernlyProjectDashboard;
