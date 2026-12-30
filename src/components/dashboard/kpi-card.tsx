"use client";

import * as React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

const MotionLink = motion.create(Link);

type Tone = "primary" | "success" | "warning" | "danger" | "info" | "neutral";

const toneIcon: Record<Tone, string> = {
  primary: "text-primary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-info",
  neutral: "text-muted-foreground",
};

const toneLine: Record<Tone, string> = {
  primary: "text-primary/55",
  success: "text-success/60",
  warning: "text-warning/70",
  danger: "text-danger/60",
  info: "text-info/60",
  neutral: "text-muted-foreground/45",
};

export function MiniSparkline({
  values,
  tone = "primary",
  className,
  width = 84,
  height = 30,
}: {
  values: number[];
  tone?: Tone;
  className?: string;
  width?: number;
  height?: number;
}) {
  const safeValues = values.filter((v) => Number.isFinite(v));
  if (safeValues.length < 2) return null;
  const min = Math.min(...safeValues);
  const max = Math.max(...safeValues);
  const span = max - min || 1;
  const points = safeValues.map((value, index) => {
    const x = (index / (safeValues.length - 1)) * width;
    const rawY = height - 3 - ((value - min) / span) * (height - 6);
    const y = Number.isFinite(rawY) ? rawY : height / 2;
    return [x, y] as const;
  });
  const path = points
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  const area = `${path} L${width},${height} L0,${height} Z`;
  const last = points[points.length - 1];
  if (!last || !Number.isFinite(last[0]) || !Number.isFinite(last[1])) return null;

  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={cn("overflow-visible", toneLine[tone], className)}
      fill="none"
    >
      <path d={area} fill="currentColor" opacity={0.12} />
      <path
        d={path}
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last[0]} cy={last[1]} r={2.1} fill="currentColor" />
    </svg>
  );
}

export interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: LucideIcon;
  href?: string;
  onClick?: () => void;
  tone?: Tone;
  delta?: {
    value: string;
    direction: "up" | "down";
    positive?: boolean;
    label?: string;
  };
  sparkline?: number[];
  meta?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  href,
  onClick,
  tone = "primary",
  delta,
  sparkline,
  meta,
  action,
  className,
}: KpiCardProps) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={cn(
              "neu-inset grid size-8 shrink-0 place-items-center rounded-[10px]",
              toneIcon[tone],
            )}
          >
            <Icon aria-hidden className="size-4" strokeWidth={1.9} />
          </span>
          <span
            className="min-w-0 truncate text-[10.5px] font-semibold tracking-[0.13em] text-muted-foreground uppercase"
            title={label}
          >
            {label}
          </span>
        </div>
        {href || onClick ? (
          <ArrowUpRight
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground/0 transition-all duration-200 group-hover:text-muted-foreground group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          />
        ) : null}
        {action ? <span className="shrink-0">{action}</span> : null}
      </div>

      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="metric-numeral text-[1.6rem] leading-none font-semibold text-foreground">
            {value}
          </div>
          {hint ? (
            <p className="mt-1.5 line-clamp-1 text-[11.5px] text-muted-foreground">{hint}</p>
          ) : null}
        </div>
        {sparkline && sparkline.length > 1 ? (
          <MiniSparkline values={sparkline} tone={tone} className="mb-0.5 shrink-0" />
        ) : null}
      </div>

      <div className="mt-auto flex min-h-5 items-center justify-between gap-2">
        {delta ? (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums",
              delta.positive === false
                ? "bg-danger/10 text-danger"
                : "bg-success/12 text-success",
            )}
            title={delta.label}
          >
            {delta.direction === "up" ? "▲" : "▼"}
            {delta.value}
          </span>
        ) : (
          <span />
        )}
        {meta}
      </div>
    </>
  );

  const reduce = useReducedMotion();
  const classes = cn(
    "group relative flex min-h-[118px] flex-col gap-2.5 overflow-hidden rounded-2xl border border-border/70 bg-card px-3.5 py-3.5 text-left transition-[box-shadow,border-color] duration-200",
    "shadow-[0_1px_0_var(--shadow-light),0_16px_34px_-26px_var(--shadow-dark)]",
    (href || onClick) && "hover:border-primary/25 hover:shadow-[0_1px_0_var(--shadow-light),0_24px_44px_-24px_var(--shadow-dark)] cursor-pointer",
    className,
  );

  if (onClick) {
    return (
      <motion.button
        type="button"
        className={classes}
        onClick={onClick}
        title={label}
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        whileHover={reduce ? undefined : { y: -2 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        {body}
      </motion.button>
    );
  }

  if (!href) {
    return (
      <motion.div
        className={classes}
        title={label}
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        {body}
      </motion.div>
    );
  }

  return (
    <MotionLink
      href={href}
      className={classes}
      title={label}
      aria-label={`${label}: ${value}. View details.`}
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={reduce ? undefined : { y: -2 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
      {body}
    </MotionLink>
  );
}
