import { Skeleton, SkeletonCard } from '../components/ui/Skeleton';

export function AnalyticsPage() {
  return (
    <section aria-labelledby="analytics-heading" className="space-y-6">
      <div>
        <h1 id="analytics-heading" className="text-2xl font-semibold tracking-tight">
          Analytics
        </h1>
        <p className="mt-1 text-sm text-muted">
          Category breakdowns, cashflow trends, and monthly comparisons.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="mt-4 h-52 w-full rounded-xl" />
        </div>
        <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-4 h-52 w-full rounded-xl" />
        </div>
      </div>

      <SkeletonCard lines={3} />
    </section>
  );
}
