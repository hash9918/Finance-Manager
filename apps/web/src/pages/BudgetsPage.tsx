import { SkeletonCard } from '../components/ui/Skeleton';

export function BudgetsPage() {
  return (
    <section aria-labelledby="budgets-heading" className="space-y-6">
      <div>
        <h1 id="budgets-heading" className="text-2xl font-semibold tracking-tight">
          Budgets
        </h1>
        <p className="mt-1 text-sm text-muted">
          Monthly category envelopes and pacing alerts.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SkeletonCard lines={2} />
        <SkeletonCard lines={2} />
        <SkeletonCard lines={2} />
      </div>
    </section>
  );
}
