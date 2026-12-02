import * as React from "react";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-[11px]",
        className,
      )}
      style={{
        background: "linear-gradient(145deg, #1d6045 0%, #0e3b2b 62%, #0a2b1f 100%)",
        boxShadow:
          "inset 0 1px 0 rgba(255,255,255,.22), 0 8px 18px -10px rgba(10,45,30,.75)",
      }}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="none">
        <path
          d="M6.4 18.2V9.4L12 5.6l5.6 3.8v8.8"
          stroke="#d8f3e3"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.9"
        />
        <path
          d="M9.4 18.2v-4.3l2.6-1.7 2.6 1.7v4.3"
          stroke="#8fdcb4"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="18.2" r="1.15" fill="#c9f2d9" />
      </svg>
      <span className="absolute inset-0 rounded-[11px] ring-1 ring-white/12" />
    </span>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <BrandMark />
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span className="font-heading text-[15px] leading-none font-extrabold tracking-[0.02em]">
            FALLKM
          </span>
          <span className="rounded-[4px] bg-primary/12 px-1 py-0.5 text-[8px] leading-none font-bold tracking-[0.08em] text-primary">
            LLP
          </span>
        </div>
        {!compact ? (
          <p className="mt-1 truncate text-[9.5px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
            Operations Command
          </p>
        ) : null}
      </div>
    </div>
  );
}
