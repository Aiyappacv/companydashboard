import { cn } from "@/lib/utils";

export const BRAND_NAME = "HAN DIGITAL";
// Official HAN DIGITAL logo asset (trimmed from the original source to remove
// excessive transparent/white padding; original asset kept alongside).
export const BRAND_LOGO_SRC = "/brand/han-digital-minimalist-navy-logo-trimmed.webp";
export const BRAND_LOGO_SRC_PNG = "/brand/han-digital-minimalist-navy-logo-trimmed.png";

const BRAND_LOGO_WIDTH = 1171;
const BRAND_LOGO_HEIGHT = 253;

type BrandLogoProps = {
  className?: string;
  priority?: boolean;
  fit?: "contain" | "cover";
  position?: "center" | "left";
};

function BrandLogo({ className, priority = false, fit = "contain", position = "center" }: BrandLogoProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static brand logo; plain img is most reliable across local/Vercel
    <img
      src={BRAND_LOGO_SRC}
      alt="HAN DIGITAL"
      width={BRAND_LOGO_WIDTH}
      height={BRAND_LOGO_HEIGHT}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
      className={cn(
        "block h-auto max-h-full w-auto max-w-full",
        fit === "contain" ? "object-contain" : "object-cover",
        position === "left" ? "object-left" : "object-center",
        className,
      )}
    />
  );
}

export function BrandMark({ className, logoClassName }: { className?: string; logoClassName?: string }) {
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden",
        className,
      )}
      aria-hidden
    >
      <BrandLogo priority className={logoClassName} />
    </span>
  );
}

export function BrandLockup({
  compact = false,
  className,
  logoClassName,
}: {
  compact?: boolean;
  className?: string;
  logoClassName?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center", compact ? "justify-start" : "w-full justify-center", className)}>
      <span
        className={cn(
          "relative flex min-w-0 items-center justify-center overflow-hidden",
          compact ? "h-10 max-w-[220px]" : "h-11 w-full max-w-[240px]",
        )}
      >
        <BrandLogo priority position="center" className={cn("h-full w-auto max-w-full", logoClassName)} />
      </span>
      {!compact ? <span className="sr-only">{BRAND_NAME} Operations Command</span> : null}
    </div>
  );
}
