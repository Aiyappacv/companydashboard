import * as React from "react";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/utils/format";

export function AvatarChip({
  name,
  tint = "#c8e7d3",
  size = "md",
  className,
  ring = false,
}: {
  name: string;
  tint?: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
  ring?: boolean;
}) {
  const dimensions = {
    xs: "size-6 text-[9px]",
    sm: "size-7 text-[10px]",
    md: "size-9 text-[11px]",
    lg: "size-12 text-sm",
  }[size];

  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full font-semibold text-foreground/80",
        dimensions,
        ring && "ring-2 ring-card",
        className,
      )}
      style={{
        background: `linear-gradient(145deg, ${tint}, color-mix(in oklch, ${tint} 74%, white))`,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,.55), 0 2px 6px -2px rgba(25,45,35,.25)",
      }}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({
  people,
  max = 4,
  size = "sm",
}: {
  people: { name: string; tint: string }[];
  max?: number;
  size?: "xs" | "sm";
}) {
  const visible = people.slice(0, max);
  const remaining = people.length - visible.length;
  return (
    <div className="flex items-center -space-x-2" aria-label={`${people.length} people`}>
      {visible.map((person) => (
        <AvatarChip
          key={person.name}
          name={person.name}
          tint={person.tint}
          size={size}
          ring
        />
      ))}
      {remaining > 0 ? (
        <span
          className={cn(
            "grid shrink-0 place-items-center rounded-full bg-muted text-[9px] font-semibold text-muted-foreground ring-2 ring-card",
            size === "xs" ? "size-6" : "size-7",
          )}
        >
          +{remaining}
        </span>
      ) : null}
    </div>
  );
}
