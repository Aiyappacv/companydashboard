import * as React from "react";
import { cn } from "@/lib/utils";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  children,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4", className)}>
      <div className="flex flex-col gap-4">
        <div className="min-w-0 max-w-4xl">
          {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
          <h1 className="font-heading text-[1.65rem] leading-[1.15] font-semibold tracking-[-0.02em] text-foreground sm:text-[1.9rem] [text-wrap:balance]">
            {title}
          </h1>
          {description ? (
            <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border/50 pt-1">
            {actions}
          </div>
        ) : null}
      </div>
      {children}
    </header>
  );
}

export function SectionHeading({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-3", className)}>
      <div>
        <h2 className="font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
          {title}
        </h2>
        {description ? (
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

export function ChartCard({
  title,
  description,
  action,
  footer,
  children,
  className,
  contentClassName,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <section
      className={cn(
        "neu-panel flex flex-col overflow-hidden rounded-2xl",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
        <div>
          <h2 className="font-heading text-[13.5px] font-semibold tracking-[-0.01em]">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action ? <div className="flex items-center gap-2">{action}</div> : null}
      </div>
      <div className={cn("flex-1 px-2 pt-3 pb-2 sm:px-3", contentClassName)}>{children}</div>
      {footer ? (
        <div className="border-t border-border/60 px-4 py-2.5 text-[11px] text-muted-foreground sm:px-5">
          {footer}
        </div>
      ) : null}
    </section>
  );
}

export function Panel({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div className={cn("neu-panel rounded-2xl", className)} {...props}>
      {children}
    </div>
  );
}
