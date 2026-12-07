"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const FALLBACK_TIME_ZONE = "Asia/Kolkata";

type DateTimeParts = {
  date: string;
  time: string;
  zone: string;
};

function resolveTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === "string" && tz.trim()) return tz;
  } catch {
    // ignore
  }
  return FALLBACK_TIME_ZONE;
}

function formatNow(timeZone: string, now: Date): DateTimeParts {
  try {
    const dateFormatter = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric",
      timeZone,
    });
    const timeFormatter = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
      timeZone,
    });
    const zoneFormatter = new Intl.DateTimeFormat("en-US", {
      timeZoneName: "short",
      timeZone,
    });

    const date = dateFormatter.format(now);
    const time = timeFormatter.format(now);
    const zonePart = zoneFormatter
      .formatToParts(now)
      .find((part) => part.type === "timeZoneName")?.value;

    let zone = zonePart || timeZone;
    // Prefer the familiar IST label for the default India deployment.
    if (timeZone === "Asia/Kolkata" && /GMT/i.test(zone)) zone = "IST";

    return { date, time, zone };
  } catch {
    // Fallback to configured application timezone if browser formatting fails.
    if (timeZone !== FALLBACK_TIME_ZONE) return formatNow(FALLBACK_TIME_ZONE, now);
    return { date: "—", time: "--:--:-- --", zone: "IST" };
  }
}

export function LiveDateTime({ className }: { className?: string }) {
  const [mounted, setMounted] = React.useState(false);
  const [timeZone] = React.useState<string>(() => {
    if (typeof window === "undefined") return FALLBACK_TIME_ZONE;
    return resolveTimeZone();
  });
  const [parts, setParts] = React.useState<DateTimeParts | null>(null);

  React.useEffect(() => {
    setMounted(true);

    const tick = () => {
      setParts(formatNow(resolveTimeZone(), new Date()));
    };

    // Sync immediately on mount and whenever the tab becomes visible again.
    tick();
    const intervalId = window.setInterval(tick, 1000);

    const handleVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    const handleFocus = () => tick();

    document.addEventListener("visibilitychange", handleVisible);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("pageshow", handleFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisible);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("pageshow", handleFocus);
    };
  }, []);

  // Stable placeholder to avoid hydration mismatch and layout shift.
  if (!mounted || !parts) {
    return (
      <div
        className={cn(
          "flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground",
          className,
        )}
        aria-label="Current date and time"
        suppressHydrationWarning
      >
        <span className="relative hidden size-1.5 shrink-0 sm:flex" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
          <span className="relative inline-flex size-1.5 rounded-full bg-success" />
        </span>
        <span className="whitespace-nowrap tabular-nums">
          <span className="hidden font-medium text-foreground/85 lg:inline">Loading date…</span>
          <span className="mx-1.5 hidden text-muted-foreground/50 lg:inline" aria-hidden>·</span>
          <span>--:--:-- --</span>
          <span className="ml-1 text-[10px] font-semibold tracking-wide text-muted-foreground/80">IST</span>
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground",
        className,
      )}
      aria-live="off"
      aria-label={`Current date and time: ${parts.date}, ${parts.time} ${parts.zone}`}
      title={`${timeZone} (${parts.zone})`}
    >
      <span className="relative hidden size-1.5 shrink-0 sm:flex" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
        <span className="relative inline-flex size-1.5 rounded-full bg-success" />
      </span>
      <span className="whitespace-nowrap tabular-nums">
        <span className="hidden font-medium text-foreground/85 lg:inline">{parts.date}</span>
        <span className="mx-1.5 hidden text-muted-foreground/50 lg:inline" aria-hidden>·</span>
        <span>{parts.time}</span>
        <span className="ml-1 text-[10px] font-semibold tracking-wide text-muted-foreground/80">{parts.zone}</span>
      </span>
    </div>
  );
}
