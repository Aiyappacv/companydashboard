"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  size = "sm",
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
  size?: "xs" | "sm";
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "neu-inset inline-flex items-center rounded-lg p-0.5",
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded-[7px] font-semibold transition-all duration-150",
              size === "xs" ? "h-5 px-1.5 text-[9.5px]" : "h-6 px-2 text-[10.5px]",
              active
                ? "bg-card text-foreground shadow-[0_1px_0_var(--shadow-light),0_2px_6px_-3px_var(--shadow-dark)] ring-1 ring-border/60"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
