import Link from "next/link";
import { Compass, Home } from "lucide-react";

export default function NotFound() {
  return (
    <div className="grid min-h-svh place-items-center bg-background px-4 py-10">
      <div className="neu-panel w-full max-w-xl rounded-2xl p-6 text-center sm:p-9">
        <span className="neu-inset mx-auto grid size-12 place-items-center rounded-xl text-primary">
          <Compass className="size-5" />
        </span>
        <p className="eyebrow mt-4">404 · Route not found</p>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">
          This workspace view does not exist
        </h1>
        <p className="mx-auto mt-2 max-w-md text-[12.5px] leading-relaxed text-muted-foreground">
          The link may be out of date. Every operational view is reachable from the
          primary navigation.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/workforce"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Home className="size-3.5" /> Workforce
          </Link>
        </div>
      </div>
    </div>
  );
}
