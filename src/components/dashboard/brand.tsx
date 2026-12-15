import Image from "next/image";
import { cn } from "@/lib/utils";

export const BRAND_NAME = "HAN DIGITAL";
// Cropped from the supplied original asset to remove excess canvas whitespace; original preserved as han-digital-logo-original.png.
export const BRAND_LOGO_SRC = "/brand/han-digital-logo.png";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden bg-white",
        className,
      )}
      aria-hidden
    >
      <Image
        src={BRAND_LOGO_SRC}
        alt="HAN DIGITAL"
        width={1172}
        height={257}
        priority
        className="h-full w-full object-contain object-center"
      />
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
        <Image
          src={BRAND_LOGO_SRC}
          alt="HAN DIGITAL"
          width={1172}
          height={257}
          priority
          className="h-full w-full object-contain object-center"
        />
      </span>
      {!compact ? <span className="sr-only">{BRAND_NAME} Operations Command</span> : null}
    </div>
  );
}
