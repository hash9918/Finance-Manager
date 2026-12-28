import { Skeleton, SkeletonCard } from '../components/ui/Skeleton';

export function CalendarPage() {
  return (
    <section aria-labelledby="calendar-heading" className="space-y-6">
      <div>
        <h1 id="calendar-heading" className="text-2xl font-semibold tracking-tight">
          Calendar
        </h1>
        <p className="mt-1 text-sm text-muted">
          Daily spending heatmap and scheduled recurring bills.
        </p>
      </div>

      <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
        <div className="flex items-center justify-between">
          <Skeleton className="h-5 w-36" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-8 rounded-lg" />
            <Skeleton className="h-8 w-8 rounded-lg" />
          </div>
        </div>
        <div className="mt-5 grid grid-cols-7 gap-2">
          {Array.from({ length: 28 }).map((_, idx) => (
            <Skeleton key={idx} className="h-12 w-full rounded-xl sm:h-16" />
          ))}
        </div>
      </div>

      <SkeletonCard lines={3} />
    </section>
  );
}
