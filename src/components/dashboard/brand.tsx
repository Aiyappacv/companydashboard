import { cn } from "@/lib/utils";

export const BRAND_NAME = "HAN DIGITAL";
// Stable public asset path (committed to git, served from /public).
export const BRAND_LOGO_SRC = "/images/han-digital-logo.png";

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
      width={1172}
      height={257}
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
        "relative flex shrink-0 items-center justify-center overflow-hidden bg-white",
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
          "relative flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-white",
          compact ? "h-9 w-[150px] px-2 py-1" : "h-11 w-full max-w-[228px] px-2 py-1",
        )}
      >
        <BrandLogo priority />
      </span>
      {!compact ? <span className="sr-only">{BRAND_NAME} Operations Command</span> : null}
    </div>
  );
}
