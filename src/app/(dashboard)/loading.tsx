import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-2.5 w-40 rounded-full" />
          <Skeleton className="h-8 w-64 rounded-lg" />
          <Skeleton className="h-3 w-full max-w-xl rounded-full" />
          <Skeleton className="h-3 w-4/5 max-w-lg rounded-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="h-8 w-32 rounded-lg" />
        </div>
      </div>
      <Skeleton className="h-12 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 10 }).map((_, index) => (
          <Skeleton key={index} className="h-[104px] rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-3 xl:grid-cols-12">
        <Skeleton className="h-[340px] rounded-2xl xl:col-span-8" />
        <Skeleton className="h-[340px] rounded-2xl xl:col-span-4" />
      </div>
      <Skeleton className="h-[420px] w-full rounded-2xl" />
      <span className="sr-only">Loading dashboard view…</span>
    </div>
  );
}
