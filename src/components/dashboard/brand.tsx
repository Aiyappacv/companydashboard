import { cn } from "@/lib/utils";

export const BRAND_NAME = "HAN DIGITAL";
// Official HAN DIGITAL orange logo (transparent). Keep this as the single source of truth.
export const BRAND_LOGO_SRC = "/brand/han-digital-orange-logo.webp";

const BRAND_LOGO_WIDTH = 2172;
const BRAND_LOGO_HEIGHT = 724;

type BrandLogoProps = {
  className?: string;
  priority?: boolean;
};

function BrandLogo({ className, priority = false }: BrandLogoProps) {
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
      className={cn("block h-full w-full object-contain object-center", className)}
    />
  );
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden",
        className,
      )}
      aria-hidden
    >
      <BrandLogo priority />
    </span>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("flex min-w-0 items-center", compact ? "" : "w-full")}>
      <span
        className={cn(
          "relative flex shrink-0 items-center justify-center overflow-hidden",
          compact ? "h-12 w-[220px]" : "h-[68px] w-full max-w-[400px]",
        )}
      >
        <BrandLogo priority />
      </span>
      {!compact ? <span className="sr-only">{BRAND_NAME} Operations Command</span> : null}
    </div>
  );
}
