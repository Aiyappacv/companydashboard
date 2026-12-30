import type { DateRangePreset } from "@/types";

export const DATA_AS_OF_ISO = "2026-12-16";
export const DATA_AS_OF_TIME = "2026-12-16T09:30:00+05:30";

const DAY_MS = 86_400_000;
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function parseDate(iso: string): Date {
  const safe = typeof iso === "string" && iso.length >= 10 ? iso.slice(0, 10) : DATA_AS_OF_ISO;
  const d = new Date(`${safe}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? new Date(`${DATA_AS_OF_ISO}T00:00:00Z`) : d;
}

export function toISODate(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return DATA_AS_OF_ISO;
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return toISODate(new Date(parseDate(iso).getTime() + days * DAY_MS));
}

export function addMonths(iso: string, months: number): string {
  const d = parseDate(iso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return toISODate(d);
}

export function diffDays(fromIso: string, toIso: string): number {
  return Math.round(
    (parseDate(toIso).getTime() - parseDate(fromIso).getTime()) / DAY_MS,
  );
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function workingDaysBetween(fromIso: string, toIso: string): number {
  const from = parseDate(fromIso);
  const to = parseDate(toIso);
  if (to <= from) return 0;
  let days = 0;
  const cursor = new Date(from);
  while (cursor < to) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) days += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function weekdayLabel(iso: string): string {
  return WEEKDAYS_SHORT[parseDate(iso).getUTCDay()];
}

export function formatDate(
  iso: string,
  options: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" },
): string {
  const d = parseDate(iso);
  const day = String(d.getUTCDate()).padStart(2, "0");
  const month = MONTHS_SHORT[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  const year2 = String(year).slice(-2);

  if (options.month === "long" && !options.year && !options.day) return MONTHS_SHORT[d.getUTCMonth()];
  if (options.month === "short" && options.year === "numeric" && options.day === "2-digit") {
    return `${day} ${month} ${year}`;
  }
  if (options.month === "short" && options.year === "2-digit") {
    return `${month} ${year2}`;
  }
  if (options.day === "2-digit" && options.month === "short" && !options.year) {
    return `${day} ${month}`;
  }
  if (options.day === "2-digit" && options.month === "short" && options.year === "numeric") {
    return `${day} ${month} ${year}`;
  }

  const parts: string[] = [];
  if (options.weekday) parts.push(WEEKDAYS_SHORT[d.getUTCDay()]);
  if (options.day) parts.push(day);
  if (options.month) {
    parts.push(
      options.month === "long"
        ? ["January","February","March","April","May","June","July","August","September","October","November","December"][d.getUTCMonth()]
        : options.month === "2-digit"
          ? String(d.getUTCMonth() + 1).padStart(2, "0")
          : month,
    );
  }
  if (options.year) parts.push(options.year === "2-digit" ? year2 : String(year));
  return parts.join(" ").trim() || `${day} ${month} ${year}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  // Deterministic IST formatting to avoid SSR/client hydration mismatches.
  const istMs = date.getTime() + (5 * 60 + 30) * 60 * 1000;
  const ist = new Date(istMs);
  const day = String(ist.getUTCDate()).padStart(2, "0");
  const month = MONTHS_SHORT[ist.getUTCMonth()];
  const year = ist.getUTCFullYear();
  const minutes = String(ist.getUTCMinutes()).padStart(2, "0");
  const rawHours = ist.getUTCHours();
  const ampm = rawHours >= 12 ? "pm" : "am";
  const hours12 = rawHours % 12 || 12;
  const hours = String(hours12).padStart(2, "0");
  return `${day} ${month} ${year}, ${hours}:${minutes} ${ampm}`;
}

export function formatMonth(iso: string): string {
  const d = parseDate(iso);
  return `${MONTHS_SHORT[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(-2)}`;
}

export function dateRangeStart(
  preset: DateRangePreset,
  asOf: string = DATA_AS_OF_ISO,
): string | null {
  switch (preset) {
    case "30d":
      return addDays(asOf, -30);
    case "90d":
      return addDays(asOf, -90);
    case "qtd": {
      const d = parseDate(asOf);
      const quarterStartMonth = Math.floor(d.getUTCMonth() / 3) * 3;
      const quarterStart = new Date(Date.UTC(d.getUTCFullYear(), quarterStartMonth, 1));
      return toISODate(quarterStart);
    }
    case "ytd":
      return `${parseDate(asOf).getUTCFullYear()}-01-01`;
    case "all":
    default:
      return null;
  }
}

export const DATE_RANGE_OPTIONS: { value: DateRangePreset; label: string }[] = [
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "qtd", label: "Quarter to date" },
  { value: "ytd", label: "Year to date" },
  { value: "all", label: "Full programme" },
];

export function periodLabel(preset: DateRangePreset): string {
  return DATE_RANGE_OPTIONS.find((option) => option.value === preset)?.label ?? "Period";
}

/** Keep only points inside the selected range, always leaving a readable line. */
export function sliceByRange<T extends { periodEnd: string }>(
  points: T[],
  preset: DateRangePreset,
  asOf: string = DATA_AS_OF_ISO,
): T[] {
  const start = dateRangeStart(preset, asOf);
  if (!start) return points;
  const filtered = points.filter((point) => point.periodEnd >= start);
  return filtered.length >= 2 ? filtered : points.slice(-2);
}

/** Format a UTC timestamp in the viewer's configured/browser timezone. Client-only. */
export function formatTimestampInLocalZone(iso: string): {
  date: string;
  time: string;
  timeZone: string;
} {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { date: "No update recorded", time: "", timeZone: "" };
  }
  let timeZone = "Asia/Kolkata";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  } catch {
    // Keep the configured application timezone fallback.
  }
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(d);
  const zonePart = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "short",
  })
    .formatToParts(d)
    .find((part) => part.type === "timeZoneName")?.value;
  return { date, time, timeZone: zonePart || timeZone };
}

/** Compact relative elapsed label from server-authoritative seconds. */
export function formatRelativeElapsed(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "Updated —";
  if (seconds < 60) return "Updated just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Updated ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `Updated ${hours}h ${minutes % 60}m ago`;
  const days = Math.floor(hours / 24);
  return `Updated ${days}d ${hours % 24}h ago`;
}

/** Build N evenly spaced period-end dates ending at the as-of date. */
export function periodEnds(
  granularity: "weekly" | "monthly" | "quarterly",
  count: number,
  asOf: string = DATA_AS_OF_ISO,
): string[] {
  const ends: string[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    if (granularity === "weekly") {
      ends.push(addDays(asOf, -index * 7));
    } else if (granularity === "monthly") {
      ends.push(addMonths(asOf, -index));
    } else {
      ends.push(addMonths(asOf, -index * 3));
    }
  }
  return ends;
}
